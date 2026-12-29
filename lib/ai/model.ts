import Anthropic from "@anthropic-ai/sdk";

import type { Channel } from "@/lib/ai/persona";
import { buildSystemPromptParts, type RecentTransaction } from "@/lib/ai/prompts";
import { LIMITS, type ModelSettings } from "@/lib/config";
import { alertOperator } from "@/lib/ai/operator-alert";
import { NO_TOKENS, type ModelMeter, type ModelOutcome, type ModelTokens } from "@/lib/backoffice/model-use";
import { AiError } from "@/lib/errors";
import { logError, logInfo } from "@/lib/log";
import type { CategoryRecord } from "@/lib/finance/types";
import type { ConversationContext } from "@/lib/finance/conversation";
import { zonedYmd } from "@/lib/finance/dates";
import { parseModelOutput, type InterpretedAction } from "@/lib/finance/schemas";

export type InterpretRequest = {
  ownerId?: string;
  services?: string[];
  text: string;
  picture?: { mime: string; base64: string } | null;
  timezone: string;
  currency: string;
  now: Date;
  recent: RecentTransaction[];
  context?: ConversationContext | null;
  preferredName?: string;
  communicationPreference?: "concise" | "detailed";
  toneNote?: string;
  setup?: string[];
  telegramUserId?: number | null;
  channel?: Channel;
  budgets?: { period: string; category: string; amount: string; currency: string }[];
  categories?: CategoryRecord[];
  goals?: { name: string; currentAmount: string; targetAmount: string; currency: string }[];
  history?: { role: "user" | "assistant"; body: string }[];
  waiting?: { lines: string[]; current: number } | null;
  people?: string[];
  about?: string[];
  open?: string[];
  lookups?: { query: string; lines: string[] }[];
  lookupsLeft?: number;
  strong?: boolean;
};

export async function interpretMessage(
  settings: ModelSettings,
  request: InterpretRequest,
  fetchImpl: typeof fetch = fetch,
  complete: Completion = chatCompletion,
): Promise<InterpretedAction> {
  const today = zonedYmd(request.now, request.timezone);
  const [stable, perTurn] = buildSystemPromptParts({
    services: request.services,
    today,
    timezone: request.timezone,
    currency: request.currency,
    recent: request.recent,
    context: request.context,
    preferredName: request.preferredName,
    communicationPreference: request.communicationPreference,
    toneNote: request.toneNote,
    setup: request.setup,
    telegramUserId: request.telegramUserId,
    channel: request.channel,
    budgets: request.budgets,
    categories: request.categories,
    goals: request.goals,
    waiting: request.waiting,
    people: request.people,
    about: request.about,
    open: request.open,
    lookups: request.lookups,
    lookupsLeft: request.lookupsLeft,
  });
  const turnSettings = request.strong ? { ...settings, model: settings.strongModel } : settings;
  const userText = request.text.slice(0, LIMITS.maxUserTextChars);
  const messages: ChatMessage[] = [{ role: "system", content: stable }, { role: "system", content: perTurn }, ...conversationTurns(request.history ?? []), { role: "user", content: withPicture(userText, request.picture) }];
  let first = "";
  let words = "";
  const switching = turnSettings.model !== settings.model;
  try {
    first = await withBackoff(() => complete(turnSettings, messages, {}, fetchImpl), turnSettings.model, switching);
  } catch (error) {
    if (outage(error)) return afterOutage(error, settings, turnSettings, messages, today, fetchImpl, complete);
    if (!(error instanceof AiError) || error.code !== "invalid") throw error;
    if (error instanceof PlainWordsReply) words = error.words;
  }
  const parsed = parseModelOutput(first, { today });
  if (parsed.success) return parsed.data;
  const retryMessages: ChatMessage[] = first
    ? [
        ...messages,
        { role: "assistant", content: first },
        {
          role: "user",
          content: `${APP_NOTE} That JSON did not match the schema (${parsed.issue}). Return one corrected JSON object using the field shapes in the instructions.`,
        },
      ]
    : words
      ? [
          ...messages,
          { role: "assistant", content: words },
          {
            role: "user",
            content: `${APP_NOTE} That reply was plain words, not JSON. Return it as one JSON object using the field shapes in the instructions: if it answers the message, put it in a chat action's message.`,
          },
        ]
      : messages;
  const retry = await attempt(turnSettings, retryMessages, {}, today, fetchImpl, complete);
  if (retry.success) return retry.data;
  if (switching) {
    const fallback = await attempt(settings, messages, {}, today, fetchImpl, complete);
    if (fallback.success) return fallback.data;
  } else if (words) {
    logInfo("ai_retry", { code: "plain_words", attempt: 2, model: settings.model });
    await pause(OUTAGE_PAUSE_MS);
    const fresh = await attempt(settings, messages, {}, today, fetchImpl, complete);
    if (fresh.success) return fresh.data;
  }
  throw new AiError("invalid", `Claude returned an invalid finance action (${retry.issue}).`);
}

const APP_NOTE = "(From the app, not the person: they never saw your last reply. Answer their message as if for the first time; don't apologise or mention a format.)";

export class PlainWordsReply extends AiError {
  constructor(readonly words: string) {
    super("invalid", "Claude answered in plain words, not JSON.");
  }
}

function outage(error: unknown): error is AiError {
  return error instanceof AiError && (error.code === "unavailable" || error.code === "timeout");
}

export const OUTAGE_PAUSE_MS = 800;

export const BACKOFF_MS = [OUTAGE_PAUSE_MS, 2_000];

export const RATE_LIMIT_PAUSE_MS = 1_500;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withBackoff<T>(call: () => Promise<T>, model: string, switching: boolean): Promise<T> {
  let unavailable = 0, limited = 0;
  for (;;) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      const wait = error.code === "rate_limit" && limited < 1 ? RATE_LIMIT_PAUSE_MS
        : error.code === "unavailable" && !switching && unavailable < BACKOFF_MS.length ? BACKOFF_MS[unavailable] : null;
      if (wait === null) throw error;
      if (error.code === "rate_limit") limited += 1; else unavailable += 1;
      logInfo("ai_retry", { code: error.code, attempt: limited + unavailable + 1, model, cause: error.message });
      await pause(wait);
    }
  }
}

const SECOND_TRY_MS = 15_000;

async function afterOutage(
  error: AiError,
  settings: ModelSettings,
  turnSettings: ModelSettings,
  messages: ChatMessage[],
  today: string,
  fetchImpl: typeof fetch,
  complete: Completion,
): Promise<InterpretedAction> {
  const switching = turnSettings.model !== settings.model;
  if (!switching) {
    logError("ai_gave_up", error);
    throw error;
  }
  const retry = await attempt(settings, messages, { timeoutMs: SECOND_TRY_MS }, today, fetchImpl, complete);
  if (retry.success) return retry.data;
  throw new AiError("invalid", `Claude returned an invalid finance action (${retry.issue}).`);
}

async function attempt(
  settings: ModelSettings,
  messages: ChatMessage[],
  options: { timeoutMs?: number },
  today: string,
  fetchImpl: typeof fetch,
  complete: Completion = chatCompletion,
): Promise<{ success: true; data: InterpretedAction } | { success: false; issue: string }> {
  let content: string;
  try {
    content = await complete(settings, messages, options, fetchImpl);
  } catch (error) {
    if (error instanceof AiError && error.code === "invalid") return { success: false, issue: error.message };
    throw error;
  }
  return parseModelOutput(content, { today });
}

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string | ContentPart[] };

const TURN_CHARS = 600;

export function conversationTurns(history: { role: "user" | "assistant"; body: string }[]): ChatMessage[] {
  const turns: ChatMessage[] = [];
  for (const item of history) {
    const body = item.body.trim().slice(0, TURN_CHARS);
    if (!body) continue;
    const last = turns.at(-1);
    if (last && last.role === item.role) last.content = `${last.content}\n\n${body}`;
    else turns.push({ role: item.role, content: body });
  }
  while (turns.at(-1)?.role === "user") turns.pop();
  return turns;
}

export type Completion = typeof chatCompletion;

const JSON_ONLY = "Reply with exactly one JSON object and nothing else: no prose, no code fences.";

function thinkingFor(model: string): Anthropic.ThinkingConfigParam | undefined {
  if (model.startsWith("claude-sonnet-5-5")) return { type: "between_tools" };
  if (model.startsWith("claude-haiku")) return { type: "disabled" };
  return undefined;
}

const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export function withPicture(text: string, picture: InterpretRequest["picture"]): ChatMessage["content"] {
  if (!picture || !PICTURE_TYPES.includes(picture.mime)) return text;
  return [{ type: "image_url", image_url: { url: `data:${picture.mime};base64,${picture.base64}` } }, { type: "text", text }];
}

function contentFor(content: ChatMessage["content"]): string | Anthropic.ContentBlockParam[] {
  if (typeof content === "string") return content;
  return content.map((part): Anthropic.ContentBlockParam => {
    if (part.type === "text") return { type: "text", text: part.text };
    const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/.exec(part.image_url.url);
    if (!match) return { type: "image", source: { type: "url", url: part.image_url.url } };
    return { type: "image", source: { type: "base64", media_type: match[1] as "image/png", data: match[2] } };
  });
}

function textOf(content: ChatMessage["content"]): string {
  return typeof content === "string" ? content : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
}

function outOfCredit(error: InstanceType<typeof Anthropic.APIError>): boolean {
  return error.status === 402 || (error.status === 400 && /credit balance/i.test(error.message));
}

async function refuseAccount(status: number | undefined, credit: boolean): Promise<never> {
  const error = new AiError("account", `Claude refused Alfred's account with status ${status ?? "unknown"}.`);
  const event = credit ? "ai_out_of_credit" : "ai_key_rejected";
  logError(event, error);
  await alertOperator(event, credit
    ? "Claude is out of credit. Alfred can't read chat messages until the Anthropic account is topped up."
    : `Claude rejected Alfred's API key (HTTP ${status ?? "unknown"}). Alfred can't read chat messages until ANTHROPIC_API_KEY is fixed.`);
  throw error;
}

export type CompletionOptions = {
  maxTokens?: number;
  timeoutMs?: number;
  meter?: ModelMeter;
};

export async function chatCompletion(
  settings: ModelSettings,
  messages: ChatMessage[],
  options: CompletionOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  await options.meter?.allow?.();
  const started = Date.now();
  let tokens = NO_TOKENS;
  try {
    const content = await askClaude(settings, messages, options, fetchImpl, (used) => { tokens = used; });
    await recordCall(options.meter, settings.model, tokens, started, "ok");
    return content;
  } catch (error) {
    await recordCall(options.meter, settings.model, tokens, started, error instanceof AiError ? error.code : "unavailable");
    throw error;
  }
}

async function recordCall(meter: ModelMeter | undefined, model: string, tokens: ModelTokens, started: number, outcome: ModelOutcome) {
  if (!meter) return;
  try {
    await meter.record({ ownerId: meter.ownerId, purpose: meter.purpose, model, tokens, latencyMs: Date.now() - started, outcome });
  } catch (error) {
    logError("model_call_record", error);
  }
}

export function meteredCompletion(meter: ModelMeter | undefined, complete: Completion = chatCompletion): Completion {
  if (!meter) return complete;
  return (settings, messages, options, fetchImpl) => complete(settings, messages, { ...options, meter }, fetchImpl);
}

async function askClaude(
  settings: ModelSettings,
  messages: ChatMessage[],
  options: CompletionOptions,
  fetchImpl: typeof fetch,
  used: (tokens: ModelTokens) => void,
): Promise<string> {
  const client = new Anthropic({ apiKey: settings.apiKey, baseURL: "https://api.anthropic.com", fetch: fetchImpl, maxRetries: 0 });
  const systemTexts = messages.filter((message) => message.role === "system").map((message) => textOf(message.content));
  const system: Anthropic.TextBlockParam[] = [...systemTexts, JSON_ONLY].map((text, index, all) => ({
    type: "text",
    text,
    ...(index === 0 || (index === all.length - 1 && all.length > 1) ? { cache_control: { type: "ephemeral" as const } } : {}),
  }));
  const turns: Anthropic.MessageParam[] = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({ role: message.role as "user" | "assistant", content: contentFor(message.content) }));
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(Earlier in our conversation.)" });
  const thinking = thinkingFor(settings.model);

  let response: Anthropic.Message;
  try {
    response = await client.messages.create(
      {
        model: settings.model,
        max_tokens: options.maxTokens ?? LIMITS.maxModelTokens,
        system,
        messages: turns,
        ...(thinking ? { thinking } : {}),
      },
      { timeout: options.timeoutMs ?? LIMITS.aiTimeoutMs },
    );
  } catch (error) {
    if (error instanceof Anthropic.APIConnectionTimeoutError) throw new AiError("timeout", "Claude timed out.");
    if (error instanceof Anthropic.RateLimitError) throw new AiError("rate_limit", "Claude rate limited the request.");
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return refuseAccount(error.status, false);
    if (error instanceof Anthropic.APIError && outOfCredit(error)) return refuseAccount(error.status, true);
    if (error instanceof Anthropic.APIConnectionError) throw new AiError("unavailable", "Claude could not be reached.");
    if (error instanceof Anthropic.APIError) throw new AiError("unavailable", `Claude failed with status ${error.status ?? "unknown"}.`);
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new AiError("timeout", "Claude timed out.");
    throw new AiError("unavailable", "Claude could not be reached.");
  }

  used({
    input: response.usage?.input_tokens ?? 0,
    output: response.usage?.output_tokens ?? 0,
    cacheWrite: response.usage?.cache_creation_input_tokens ?? 0,
    cacheRead: response.usage?.cache_read_input_tokens ?? 0,
  });
  if (response.stop_reason === "refusal") throw new AiError("invalid", "Claude declined the request.");
  if (response.stop_reason === "max_tokens") throw new AiError("invalid", "Claude truncated the finance action.");
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("").trim();
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start === -1 || end <= start) {
    if (text) throw new PlainWordsReply(text.slice(0, 2_000));
    throw new AiError("invalid", "Claude returned empty JSON.");
  }
  const content = text.slice(start, end + 1);
  if (content.length > 12_000) throw new AiError("invalid", "Claude returned too much JSON.");
  return content;
}
