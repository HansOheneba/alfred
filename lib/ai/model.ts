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
  /** Whose message this is, so the call can be recorded against them. Never sent to the model. */
  ownerId?: string;
  /** Optional management adapters available for this owner/channel; availability is checked again by the server. */
  services?: string[];
  text: string;
  /** The picture this turn's words were read from, for the model to look at on this turn only. */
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
  /** Who Alfred is talking to, so it knows whether to name who built it. */
  telegramUserId?: number | null;
  channel?: Channel;
  budgets?: { period: string; category: string; amount: string; currency: string }[];
  categories?: CategoryRecord[];
  goals?: { name: string; currentAmount: string; targetAmount: string; currency: string }[];
  history?: { role: "user" | "assistant"; body: string }[];
  /** Bank payments waiting for a label, so the user can answer about them in their own words. */
  waiting?: { lines: string[]; current: number } | null;
  /** What the user has told Alfred about people, one "Name: note" per line. */
  people?: string[];
  /** What Alfred has learnt about the user, one note per line. */
  about?: string[];
  /** What's open in the conversation: what Alfred just asked, offered, or promised. */
  open?: string[];
  /** What the model looked up earlier in this turn, with the results. */
  lookups?: { query: string; lines: string[] }[];
  /** How many more lookup rounds the model may ask for; 0 means answer now. */
  lookupsLeft?: number;
  /** Use the stronger model, for turns that need more care. */
  strong?: boolean;
};

export async function interpretMessage(
  settings: ModelSettings,
  request: InterpretRequest,
  fetchImpl: typeof fetch = fetch,
  /** Which completion answers; tests and evals can swap it. */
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
    // A brief overload or rate limit is tried again after a pause, so the person never has to resend.
    first = await withBackoff(() => complete(turnSettings, messages, {}, fetchImpl), turnSettings.model, switching);
  } catch (error) {
    if (outage(error)) return afterOutage(error, settings, turnSettings, messages, today, fetchImpl, complete);
    if (!(error instanceof AiError) || error.code !== "invalid") throw error;
    if (error instanceof PlainWordsReply) words = error.words;
  }
  const parsed = parseModelOutput(first, { today });
  if (parsed.success) return parsed.data;
  // Shown its own reply and what was wrong with it, the model fixes the shape
  // instead of guessing again, so a reply in plain words keeps what it said.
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
  // A last try on the everyday model, when this turn asked for a different one.
  if (switching) {
    const fallback = await attempt(settings, messages, {}, today, fetchImpl, complete);
    if (fallback.success) return fallback.data;
  } else if (words) {
    // Plain words twice is usually a passing slip: one fresh try after a pause, from the person's own message.
    logInfo("ai_retry", { code: "plain_words", attempt: 2, model: settings.model });
    await pause(OUTAGE_PAUSE_MS);
    const fresh = await attempt(settings, messages, {}, today, fetchImpl, complete);
    if (fresh.success) return fresh.data;
  }
  // The schema issue (field paths and messages, never the user's words) is what the logs need to explain a fallback.
  throw new AiError("invalid", `Claude returned an invalid finance action (${retry.issue}).`);
}

/**
 * Starts the app's own correction of a reply's shape. The person never saw that reply, so the
 * corrected one answers them as if for the first time, without apologising for a format.
 */
const APP_NOTE = "(From the app, not the person: they never saw your last reply. Answer their message as if for the first time; don't apologise or mention a format.)";

/** A reply in plain words with no JSON in it. The words stay out of messages and logs. */
export class PlainWordsReply extends AiError {
  constructor(readonly words: string) {
    super("invalid", "Claude answered in plain words, not JSON.");
  }
}

/** Claude being down or too slow, as opposed to a reply that couldn't be used. */
function outage(error: unknown): error is AiError {
  return error instanceof AiError && (error.code === "unavailable" || error.code === "timeout");
}

/** A pause before retrying a model that just failed, long enough for a brief overload to pass. */
export const OUTAGE_PAUSE_MS = 800;

/** The pauses before each retry of a model that's overloaded or down: about 0.8s, then 2s. */
export const BACKOFF_MS = [OUTAGE_PAUSE_MS, 2_000];

/** A rate limit is tried once more, after a longer pause. */
export const RATE_LIMIT_PAUSE_MS = 1_500;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs a model call, trying again with growing pauses when it fails for a reason that passes: an overload
 * or outage (twice, unless the turn can move to the everyday model instead) or a rate limit (once). Each
 * retry is logged with its cause. A timeout isn't retried: it has already used most of the time a reply has.
 */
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

/** How long a second try may take, so both fit in one request with time left for the reply. */
const SECOND_TRY_MS = 15_000;

/**
 * After Claude failed or timed out: one more try on the everyday model when
 * the turn asked for a stronger one. The everyday model was already retried
 * with backoff, and a timeout on it used most of the time budget, so it gives up
 * there with the cause logged.
 */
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
  // The same model was already tried again with backoff; only a move to the everyday model is left.
  if (!switching) {
    logError("ai_gave_up", error);
    throw error;
  }
  const retry = await attempt(settings, messages, { timeoutMs: SECOND_TRY_MS }, today, fetchImpl, complete);
  if (retry.success) return retry.data;
  throw new AiError("invalid", `Claude returned an invalid finance action (${retry.issue}).`);
}

/** One completion read as a finance action; an unreadable reply comes back as an issue instead of throwing. */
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

/** How much of an earlier message the model sees. */
const TURN_CHARS = 600;

/**
 * Earlier messages as real chat turns, oldest first, so the model reads the
 * latest message as a reply to what was just said. Messages in a row from the
 * same side are joined, since the API expects turns to alternate.
 */
export function conversationTurns(history: { role: "user" | "assistant"; body: string }[]): ChatMessage[] {
  const turns: ChatMessage[] = [];
  for (const item of history) {
    const body = item.body.trim().slice(0, TURN_CHARS);
    if (!body) continue;
    const last = turns.at(-1);
    if (last && last.role === item.role) last.content = `${last.content}\n\n${body}`;
    else turns.push({ role: item.role, content: body });
  }
  // The latest message is the user's, so the turns before it end with Alfred.
  while (turns.at(-1)?.role === "user") turns.pop();
  return turns;
}

/** One model call returning the reply text; chatCompletion is Claude's. */
export type Completion = typeof chatCompletion;

/** How the reply must look, added after every system prompt: the callers parse it as JSON. */
const JSON_ONLY = "Reply with exactly one JSON object and nothing else: no prose, no code fences.";

/**
 * Thinking off where the model allows it: the replies are
 * short JSON, and thinking would add cost and seconds to every turn. Haiku 5.5
 * takes "disabled"; Sonnet 5.5 rejects it and turns thinking off with
 * "between_tools" (with no tools, it never thinks). Other models keep their default.
 */
function thinkingFor(model: string): Anthropic.ThinkingConfigParam | undefined {
  if (model.startsWith("claude-sonnet-5-5")) return { type: "between_tools" };
  if (model.startsWith("claude-haiku")) return { type: "disabled" };
  return undefined;
}

/** Claude reads these picture types; anything else goes as words only. */
const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** The message with the picture its words came from, so the model sees it as the person did. */
export function withPicture(text: string, picture: InterpretRequest["picture"]): ChatMessage["content"] {
  if (!picture || !PICTURE_TYPES.includes(picture.mime)) return text;
  return [{ type: "image_url", image_url: { url: `data:${picture.mime};base64,${picture.base64}` } }, { type: "text", text }];
}

/** Claude has no image_url parts: a data URL becomes a base64 image block. */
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

/** Out of credit: Claude answers 400 "credit balance is too low", not 402. */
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
  /** Records the call (tokens and how it ended) for the team's usage page. */
  meter?: ModelMeter;
};

/** One call to Claude. With a meter, the call is recorded once when it ends, whether it answered or failed. */
export async function chatCompletion(
  settings: ModelSettings,
  messages: ChatMessage[],
  options: CompletionOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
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

/** A failed recording is logged and never reaches the person's reply. */
async function recordCall(meter: ModelMeter | undefined, model: string, tokens: ModelTokens, started: number, outcome: ModelOutcome) {
  if (!meter) return;
  try {
    await meter.record({ ownerId: meter.ownerId, purpose: meter.purpose, model, tokens, latencyMs: Date.now() - started, outcome });
  } catch (error) {
    logError("model_call_record", error);
  }
}

/** Wraps a completion so every call it makes is recorded with this meter. */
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
  // The base URL is fixed so a proxy configured for other tools on this machine can't redirect the calls.
  // Retries are Alfred's own (see interpretMessage), so the SDK makes exactly one attempt.
  const client = new Anthropic({ apiKey: settings.apiKey, baseURL: "https://api.anthropic.com", fetch: fetchImpl, maxRetries: 0 });
  // System messages become system blocks, each cached: the first is the long, stable part.
  const systemTexts = messages.filter((message) => message.role === "system").map((message) => textOf(message.content));
  const system: Anthropic.TextBlockParam[] = [...systemTexts, JSON_ONLY].map((text, index, all) => ({
    type: "text",
    text,
    // At most two cache breakpoints: after the stable part and after the whole system prompt.
    ...(index === 0 || (index === all.length - 1 && all.length > 1) ? { cache_control: { type: "ephemeral" as const } } : {}),
  }));
  const turns: Anthropic.MessageParam[] = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({ role: message.role as "user" | "assistant", content: contentFor(message.content) }));
  // The conversation must open with the person; earlier history can start with Alfred.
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
    // A body that times out while it is read surfaces as the fetch's own timeout.
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new AiError("timeout", "Claude timed out.");
    throw new AiError("unavailable", "Claude could not be reached.");
  }

  // Tokens are paid for even when the reply can't be used, so they're counted before it is read.
  used({
    input: response.usage?.input_tokens ?? 0,
    output: response.usage?.output_tokens ?? 0,
    cacheWrite: response.usage?.cache_creation_input_tokens ?? 0,
    cacheRead: response.usage?.cache_read_input_tokens ?? 0,
  });
  if (response.stop_reason === "refusal") throw new AiError("invalid", "Claude declined the request.");
  if (response.stop_reason === "max_tokens") throw new AiError("invalid", "Claude truncated the finance action.");
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("").trim();
  // Claude has no JSON mode here, so take the object out of anything wrapped around it.
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start === -1 || end <= start) {
    if (text) throw new PlainWordsReply(text.slice(0, 2_000));
    throw new AiError("invalid", "Claude returned empty JSON.");
  }
  const content = text.slice(start, end + 1);
  if (content.length > 12_000) throw new AiError("invalid", "Claude returned too much JSON.");
  return content;
}
