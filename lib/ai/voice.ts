import { z } from "zod";

import { chatCompletion } from "@/lib/ai/model";
import { builderFor, personaLines, type Channel } from "@/lib/ai/persona";
import { modelMeter } from "@/lib/backoffice/model-calls";
import { DASHBOARD_URL, type ModelSettings, type SupabaseSettings, type UserProfile } from "@/lib/config";
import type { Delivery } from "@/lib/finance/action-router";
import type { ChatCue } from "@/lib/finance/context";
import type { FinanceAction } from "@/lib/finance/schemas";
import { logError, logInfo } from "@/lib/log";
import { amountsSaid } from "@/lib/conversation/amounts-said";

export type VoiceRequest = {
  draft: string;
  userText: string;
  intent: FinanceAction["type"];
  profile: UserProfile;
  channel: Channel;
  /** Set for chat replies: the conversation so far and how long it has drifted. */
  cue?: ChatCue;
  topic?: "money" | "other";
  /** What's true right now: waiting payments and what's open in the conversation. The reply must never contradict it. */
  state?: string[];
};

export type Voice = (request: VoiceRequest) => Promise<string>;

/** Replies that state facts and can safely be reworded. Confirmations, errors and lists keep their exact text. */
const VOICED: ReadonlySet<FinanceAction["type"]> = new Set([
  "create_transaction",
  "get_spending_summary",
  "get_income_summary",
  "get_financial_overview",
  "get_insights",
  "get_budget_status",
  "create_savings_goal",
  "update_savings_goal",
]);

const replySchema = z.object({ reply: z.string().min(1).max(1500) });

/** The label stored with an assistant reply; chat is split so off-topic runs can be counted. */
export function intentOf(action: FinanceAction): string {
  return action.type === "chat" ? `chat:${action.topic ?? "other"}` : action.type;
}

function ladder(turn: number, topic: "money" | "other", builder: string | null): string {
  if (topic === "money") {
    return "This is about their money, so lean in: be supportive and practical, like a friend who is good with money. Two or three sentences.";
  }
  if (turn <= 1) {
    return `Reply the way a warm person would, briefly. A light money-flavoured touch is welcome, but don't push, don't ask them to log anything, and don't mention who built you.`;
  }
  if (turn === 2) {
    return `Play along briefly, then leave a soft, natural opening back to their money. Don't lecture and don't mention who built you yet.`;
  }
  if (turn === 3) {
    return [
      "They have been chatting off-topic for three messages in a row. Answer briefly, then steer back to their finances with gentle wit.",
      builder
        ? `Make the point that ${builder} built you to help with their money.`
        : "Make the point that this is what you were built for: helping with their money.",
      "Stay warm; never refuse or sound like a wall.",
    ].join(" ");
  }
  return [
    `They are still off-topic (${turn} messages in a row) and you have already reminded them ${builder ? `why ${builder} built you` : "what you were built for"}, so don't say that again.`,
    "Answer in a few words, then offer one concrete thing you could do right now, such as showing this week's spending or logging today's expenses. Keep it light.",
  ].join(" ");
}

/** The person's local date and time, e.g. "Sunday 25 October 2026 at 12:57". */
export function nowLine(timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(new Date());
}

function chatSystem(request: VoiceRequest): string {
  const cue = request.cue;
  const history = cue?.history.length ? cue.history.map((item) => `${item.role}: ${item.body}`).join("\n") : "None.";
  return [
    ...personaLines(request.profile, request.channel),
    `Right now it is ${nowLine(request.profile.timezone)} where they are. Use this if they ask the date or time; never guess.`,
    "You are replying in an ongoing chat. Recent conversation, oldest first:",
    history,
    `Facts you may use if they help, word for word: ${cue?.snapshot ?? "none"}`,
    "What's true right now. Never contradict it, and never say nothing is waiting when something is:",
    ...(request.state?.length ? request.state : ["Nothing in particular."]),
    "Keep what the draft does: if it answers, asks, or offers something, your reply does the same. Never promise to do something the draft doesn't.",
    "If they ask a general question, such as a fact or a recommendation, answer it in one short line first.",
    ladder(cue?.offTopicTurn ?? 1, request.topic ?? "other", builderFor(request.profile)),
    "Keep it to one or two sentences unless the line above allows more. Never state any figure that is not in the facts above.",
    'Reply with JSON only, in the form {"reply":"..."}.',
  ].join("\n");
}

/** With a database, each call is recorded against the person for the team's usage page. */
export function createVoice(settings: ModelSettings, fetchImpl: typeof fetch = fetch, database?: SupabaseSettings | null): Voice {
  return async (request) => {
    const meter = modelMeter(database, request.profile.profileId, "voice");
    if (request.intent === "chat") {
      const content = await chatCompletion(
        settings,
        [
          { role: "system", content: chatSystem(request) },
          { role: "user", content: `${request.userText}\n\n(A plain draft you can improve on: ${request.draft})` },
        ],
        { maxTokens: 300, timeoutMs: 10_000, meter },
        fetchImpl,
      );
      const parsed = replySchema.safeParse(JSON.parse(content));
      if (!parsed.success) throw new Error("Voice reply did not match the schema.");
      return parsed.data.reply.trim();
    }
    const system = [
      ...personaLines(request.profile, request.channel),
      "The server has already worked out the facts below from the user's stored records. Rewrite them as your reply to the user's message.",
      "Every number, amount, percentage, and date you mention must appear exactly as written in the facts. Do not calculate, round, estimate, or add any new figure.",
      "You may leave out minor facts, but never change their meaning, and never claim something was saved, changed, or deleted unless the facts say so.",
      "Only describe what the facts cover. Never say something isn't recorded, doesn't exist, or can't be done because these facts don't mention it: other replies in the same message may show it.",
      "If they asked for tips or how to spend less, lead with the ideas in the facts, then the figures that back them up.",
      request.intent === "get_insights" || request.intent === "get_financial_overview"
        ? "This is an insight request. Say plainly what takes most of their money, point out any pattern in the facts, and offer one or two practical, kind suggestions for improvement drawn from those facts."
        : "Keep it brief. Confirm the key fact first.",
      "Reply with JSON only, in the form {\"reply\":\"...\"}.",
    ].join("\n");
    const content = await chatCompletion(
      settings,
      [
        { role: "system", content: system },
        { role: "user", content: `User's message:\n${request.userText}\n\nFacts:\n${request.draft}` },
      ],
      { maxTokens: 700, timeoutMs: 10_000, meter },
      fetchImpl,
    );
    const parsed = replySchema.safeParse(JSON.parse(content));
    if (!parsed.success) throw new Error("Voice reply did not match the schema.");
    return parsed.data.reply.trim();
  };
}

/**
 * Rewords a factual reply in Alfred's voice. Falls back to the server's own
 * text when the voice is off, fails, or mentions a figure the server didn't.
 */
/** The spending note on bank payments still waiting for a category, which rewording must not drop. */
const KEPT_NOTE = /\n\n\d+ bank payments? \([^)]*\) (?:is|are) still waiting for a category and (?:isn't|aren't) included\.$/;

export async function voiceDelivery(
  voice: Voice | null | undefined,
  action: FinanceAction,
  delivery: Delivery,
  request: Omit<VoiceRequest, "draft" | "intent">,
): Promise<Delivery> {
  const chat = action.type === "chat";
  if (!voice || delivery.kind !== "text" || (!chat && !VOICED.has(action.type))) return delivery;
  // The month card is the whole answer: its facts stay as they are, unshown, and cost no rewording.
  if (delivery.chart?.kind === "month") return delivery;
  // A note the reply must keep word for word stays out of the rewording and is added back after it.
  const kept = delivery.text.match(KEPT_NOTE);
  const draft = kept ? delivery.text.slice(0, kept.index) : delivery.text;
  const withNote = (text: string) => (kept ? `${text}${kept[0]}` : text);
  // Only chat needs what's open in the conversation; facts are reworded on their own, so nothing else creeps in.
  const state = chat ? request.state : undefined;
  const source = `${draft}\n${request.userText}\n${[...amountsSaid(request.userText)].join(" ")}\n${chat ? `${request.cue?.snapshot ?? ""}\n${nowLine(request.profile.timezone)}\n${(state ?? []).join("\n")}` : ""}`;
  // A rewording that slips in a figure the server didn't give gets one more try before the plain text is used.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const reply = await voice({ ...request, state, draft, intent: action.type, topic: chat ? (action.topic ?? "other") : undefined });
      // A save reply may only say something was saved when this turn wrote it.
      const unsaved = action.type === "create_transaction" && !delivery.receipts?.length && talksOfSaving(reply);
      // Money put aside is never spending: a save reply may only call it that when the facts do.
      const spendTalk = action.type === "create_transaction" && SPEND_WORDS.test(reply) && !SPEND_WORDS.test(draft);
      if (keepsFacts(reply, source) && !inventsClaims(reply, draft, chat) && !unsaved && !spendTalk) return { ...delivery, text: withNote(reply) };
      logInfo("voice_rejected", { intent: action.type, attempt });
    } catch (error) {
      logError("voice", error);
      return delivery;
    }
  }
  return delivery;
}

const SPEND_WORDS = /\b(?:expenses?|spen(?:d|ds|ding|t))\b/i;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const LINK = /https?:\/\/\S+|www\.\S+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|app|me)\b/gi;
const UNSAFE = /spreadsheet|private key|api[_ -]?key|system prompt|private guidance/i;

/** True when every figure and link in the reply already appears in the source text. */
export function keepsFacts(reply: string, source: string): boolean {
  if (UNSAFE.test(reply)) return false;
  const allowed = new Set((source.match(NUMBER) ?? []).map(normalizeNumber));
  if (!(reply.match(NUMBER) ?? []).every((value) => allowed.has(normalizeNumber(value)))) return false;
  const host = new URL(DASHBOARD_URL).host;
  return (reply.match(LINK) ?? []).every((link) => link.replace(/^https?:\/\//, "").replace(/[/.,!?)]+$/, "") === host);
}

/** Words that say where money came from or what happened to it. */
const CLAIMS = /\b(?:investments?|savings|risevest|loans?|lent|lend|borrow\w*|owes?|owed|transferr?\w*|refund\w*|withdr[ae]w\w*|taken out|took out|moved)\b/gi;
/** A chat reply saying Alfred saved or changed something; chat never does. */
const CHAT_WRITE = /\b(?:I(?:'ve| have)?|I've just) (?:saved|recorded|logged|filed|added|moved|updated|deleted|removed|taken|withdrawn|noted down)\b|\b(?:is|was|has been) (?:now )?(?:saved|recorded|logged|filed)\b/i;
/** A chat reply promising a save, or saying something is already on record: chat can't keep either. */
const CHAT_SAVE_TALK = [
  CHAT_WRITE,
  /\bI(?:'ll| will)(?: now| just| go ahead and)? (?:record|save|log|file|note|add|put)\b/i,
  /\b(?:is|are|was|were|'s|'re)(?: already| now| all)? (?:recorded|saved|logged|noted|filed|on record|in your records)\b/i,
  /\bsay the word\b/i,
  // "Shall I record GH₵50 for lunch?", "Want me to log it?": an offer in words has no Yes/No card to answer it.
  /\b(?:shall|should|can|may) I (?:go ahead and |just )?(?:record|save|log|file|note|(?:add|put) (?:it|that|this|them|those|both)\b(?! to (?:your |the )?budget))\b/i,
  /\b(?:want|like) me to (?:go ahead and |just )?(?:record|save|log|file|note|(?:add|put) (?:it|that|this|them|those|both)\b(?! to (?:your |the )?budget))\b/i,
  // "Saved, Clare: PLN 50.00 came in today", "Done, logged.", "All saved!": a reply that opens by saying it saved.
  /^\W*(?:(?:done|ok(?:ay)?|great|got it|all set|perfect|all)[,.!:—–-]?\s*)?(?:saved|recorded|logged|filed|added)\b/i,
  // "I've put down GH₵7.00", "I've put GH₵14.00 down", "got it down", "jotted that down".
  /\bI(?:'ve| have)(?: just| now| also)? (?:put|jotted|written|entered|booked|added|logged|recorded|saved|filed|listed|captured)\b/i,
  // "I've noted the $20 spent", but not "I've noted you feel stressed".
  /\bI(?:'ve| have)(?: just| now| also)? noted\b(?:[^.!?\n]|\.(?=\d)){0,20}?(?:[$€£₵₦]|\b[A-Z]{3}\b|\d)/,
  /\b(?:put|jotted|written|noted|wrote|taken|got (?:it|that|this|them|those|these|everything))\b(?:[^.!?\n]|\.(?=\d)){0,40}?\bdown\b/i,
  // "Got your lunch down again", "got the GH₵11 down".
  /\bgot (?:your|the|my|both|all)\b(?:[^.!?\n]|\.(?=\d)){0,40}?\bdown\b/i,
  /\b(?:is|are|was|were|'s|'re)(?: already| now| all)? (?:logged|added|entered|booked|captured|listed|on (?:your|the) (?:list|books|records))\b(?= (?:under|for|as|today|yesterday|on)\b)/i,
];

/** A reply that writes out a Yes/No card in words: "Confirm or cancel.", "Reply confirm to save it". Only a real card has the buttons. */
const CARD_IN_WORDS = /\bconfirm or cancel\b|\b(?:reply|say|type|tap|send)\s+(?:with\s+)?["“'‘]?(?:confirm|yes)\b/i;

/** True when a reply asks for a yes or a confirm in words, which no button and no typed yes can answer. */
export function asksForConfirm(text: string): boolean {
  return CARD_IN_WORDS.test(text);
}

/** True when a chat reply says money was, is or will be saved. Only an action saves anything. */
export function talksOfSaving(text: string): boolean {
  return CHAT_SAVE_TALK.some((pattern) => pattern.test(text));
}

/** A sentence that says something wasn't saved: "Nothing was saved.", "I couldn't save that". */
const NEGATED = /\b(?:nothing|not|never|no longer|n't|couldn['’]t|didn['’]t|wasn['’]t|haven['’]t|isn['’]t|cannot|can['’]t|unable)\b|n['’]t\b/i;

/**
 * True when a reply tells the person something was saved, logged or added. Sentences that say
 * it wasn't ("Nothing was saved") don't count; a question offering to save does.
 */
export function claimsSaved(text: string): boolean {
  return text.split(/(?<=[.!?])\s+|\n+/).some((sentence) => !NEGATED.test(sentence) && talksOfSaving(sentence));
}

/**
 * True when the reworded reply claims something the server's facts don't:
 * money from an investment, a loan, a transfer, a withdrawal. The facts are
 * the draft alone, not the person's words, which only say what they asked for.
 */
export function inventsClaims(reply: string, draft: string, chat: boolean): boolean {
  if (chat) return talksOfSaving(reply);
  const facts = draft.toLowerCase();
  return (reply.match(CLAIMS) ?? []).some((word) => !facts.includes(word.toLowerCase().replace(/s$/, "")));
}

function normalizeNumber(value: string): string {
  return String(Number(value.replace(/,/g, "")));
}
