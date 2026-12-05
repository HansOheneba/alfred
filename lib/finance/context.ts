import type { InterpretRequest } from "@/lib/ai/model";
import { setupLines } from "@/lib/onboarding/answers";
import type { Channel } from "@/lib/ai/persona";
import { isPaymentNoticeIntent, type ChatMessageRecord, type MessageLog } from "@/lib/accounts/messages";
import type { UserProfile } from "@/lib/config";
import { LIMITS } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { amountFix, applyFollowUp, readConversation, type ConversationContext } from "@/lib/finance/conversation";
import { actionsOf, type InterpretedAction, type LookupQuery } from "@/lib/finance/schemas";
import { isSpending, readCategories } from "@/lib/finance/categories";
import { readReporting, type FinanceStore } from "@/lib/finance/store";
import type { AttentionSummary } from "@/lib/finance/accounting/types";
import { zonedYmd } from "@/lib/finance/dates";
import { formatMinor, toMinor } from "@/lib/finance/money";
import { logError } from "@/lib/log";
import type { TransactionRecord } from "@/lib/finance/types";
import { conversationalFallback } from "@/lib/telegram/messages";
import { lookupStep, type Progress } from "@/lib/conversation/steps";
import { basicQuestion } from "@/lib/finance/basic-questions";
import { simpleLog, simpleLogAction } from "@/lib/finance/simple-log";
import { budgetCommand } from "@/lib/finance/budget-save";
import { checksOnSafety, soundsLikeCrisis } from "@/lib/conversation/crisis";
import { keepToStatedCurrency, wordsForCurrency } from "@/lib/finance/stated-currency";

export async function interpretWithContext(input: {
  services?: string[];
  text: string;
  profile: UserProfile;
  store: FinanceStore;
  now: Date;
  interpret: (request: InterpretRequest) => Promise<InterpretedAction>;
  messages?: MessageLog | null;
  excludeClientId?: string | null;
  channel: Channel;
  /** Bank payments waiting for a label, which the user may be answering about. */
  waiting?: { lines: string[]; current: number } | null;
  /** False while a bank payment notice is in focus: a reply there is read with that payment in mind. */
  plainLogs?: boolean;
  /** What the user has told Alfred about people. */
  people?: string[];
  /** What Alfred has learnt about the user themself. */
  about?: string[];
  /** Use the stronger model for this turn. */
  strong?: boolean;
  /** Runs the model's lookups for this person; without it the model answers from what's in its prompt. */
  lookup?: (queries: LookupQuery[]) => Promise<{ query: string; lines: string[] }[]>;
  /** Works out what's open in the conversation from its recent messages. */
  open?: (history: ChatMessageRecord[]) => string[];
  /** Hears what Alfred is doing, for the live step shown while a reply is worked out. */
  progress?: Progress | null;
}): Promise<{ action: InterpretedAction; context: ConversationContext | null; cue: ChatCue; /** Why the model gave nothing usable, so `action` is a stock fallback: its reply couldn't be read, or it was down or too slow. */ unread?: "invalid" | "outage" | "account"; /** Lookup rounds the model took. */ lookedUp?: number; /** What those lookups returned. */ found?: { query: string; lines: string[] }[] }> {
  const ownerId = input.profile.profileId;
  const [transactions, context, budgets, goals, history, reporting, categories] = await Promise.all([
    input.store.listTransactions(ownerId),
    readConversation(input.store, ownerId),
    input.store.listBudgets(ownerId),
    input.store.listSavingsGoals(ownerId),
    input.messages ? input.messages.listRecent(ownerId, LIMITS.maxHistory) : Promise.resolve([]),
    readReporting(input.store, ownerId),
    readCategories(input.store, ownerId),
  ]);
  const recent = transactions
    .filter((item) => item.status === "active")
    .sort((left, right) => right.transactionDate.localeCompare(left.transactionDate) || right.rowNumber - left.rowNumber)
    .slice(0, LIMITS.recentContext)
    .map((item) => ({
      transactionId: item.transactionId,
      transactionDate: item.transactionDate,
      type: item.type,
      amount: item.amount,
      currency: item.currency,
      category: item.category,
      description: item.description.slice(0, 80),
    }));
  // Deterministic private payment notices are not an extra source of model
  // history. The normal, user-requested ledger context remains unchanged.
  const ownHistory = withoutCrisis(history.filter((item) => !item.paymentNotice && !isPaymentNoticeIntent(item.intent) && (!input.excludeClientId || item.clientId !== input.excludeClientId)));
  // Budgets are set month by month; only this month's are the ones they have now.
  const today = zonedYmd(input.now, input.profile.timezone);
  const thisMonth = today.slice(0, 7);
  const cue: ChatCue = {
    offTopicTurn: offTopicStreak(ownHistory) + 1,
    history: ownHistory.slice(-8).map((item) => ({ role: item.role, body: historyBody(item).slice(0, 400) })),
    snapshot: snapshotLine(reporting, input.profile, input.now, input.text),
    attention: reporting.attention,
  };
  let interpreted: InterpretedAction;
  let lookedUp = 0;
  let fromRules = false;
  let found: { query: string; lines: string[] }[] = [];
  let log: ReturnType<typeof simpleLog> = null;
  try {
    const open = input.open?.(ownHistory);
    const askWith = (lookups: { query: string; lines: string[] }[], lookupsLeft: number | undefined, recentHistory: ChatMessageRecord[]) => input.interpret({
      ownerId,
      services: input.services,
      text: input.text,
      timezone: input.profile.timezone,
      currency: input.profile.currency,
      now: input.now,
      recent,
      context,
      preferredName: input.profile.preferredName,
      communicationPreference: input.profile.communicationPreference,
      toneNote: input.profile.toneNote,
      setup: setupLines(input.profile.setup, input.profile.currency),
      telegramUserId: input.profile.telegramUserId,
      channel: input.channel,
      categories,
      budgets: budgets.filter((item) => item.period === thisMonth).slice(0, 12).map((item) => ({
        period: item.period,
        category: item.category,
        amount: item.amount,
        currency: item.currency,
      })),
      goals: goals.slice(0, 8).map((item) => ({
        name: item.name,
        currentAmount: item.currentAmount,
        targetAmount: item.targetAmount,
        currency: item.currency,
      })),
      history: recentHistory.map((item) => ({
          role: item.role,
          body: item.body.slice(0, 500),
        })),
      waiting: input.waiting,
      people: input.people,
      about: input.about,
      strong: input.strong,
      open,
      lookups,
      lookupsLeft,
    });
    // An answer that can't be read is asked for once more without the recent conversation, which is
    // what most often throws it off. Only that failure costs the extra call.
    let retried = false;
    const ask = async (lookups: { query: string; lines: string[] }[], lookupsLeft: number | undefined) => {
      try {
        return await askWith(lookups, lookupsLeft, ownHistory);
      } catch (error) {
        if (retried || !(error instanceof AiError) || error.code !== "invalid") throw error;
        retried = true;
        logError("interpret_unread_retry", error);
        return askWith(lookups, lookupsLeft, []);
      }
    };
    // The model may look records up before it answers: at most two rounds, then it answers with what it has.
    let lookups: { query: string; lines: string[] }[] = [];
    // Everyday questions with one right answer, and short spends whose item names a category ("okada 7"),
    // skip the model, unless they may be answering about a bank payment.
    log = input.waiting?.current || input.plainLogs === false ? null : simpleLog(input.text, input.profile.currency, categories);
    // "Make that 22" or "actually 22" right after a save changes that entry's amount.
    const newAmount = input.waiting?.current || input.plainLogs === false ? null : amountFix(input.text, context);
    const question = newAmount || input.waiting?.current ? null : basicQuestion(input.text);
    const ruled = !newAmount && !question && log?.category ? simpleLogAction(log, log.category, today) : null;
    // "Budget 300 for food this month" or "Set transport to 150" is a budget, read without the model too.
    const budget = input.waiting?.current || newAmount || question || ruled ? null : budgetCommand(input.text, input.now, input.profile.timezone, categories);
    const budgeted = budget ? { type: "set_budget" as const, category: budget.category, amount: budget.amount, currency: input.profile.currency, period: budget.period } : null;
    fromRules = Boolean(newAmount || ruled || budgeted);
    const fixed = newAmount ?? question ?? ruled ?? budgeted;
    interpreted = fixed ?? await ask(lookups, input.lookup ? LOOKUP_ROUNDS : undefined);
    while (input.lookup && lookedUp < LOOKUP_ROUNDS && lookupsIn(interpreted).length > 0) {
      input.progress?.(lookupStep(lookupsIn(interpreted)));
      lookups = [...lookups, ...(await input.lookup(lookupsIn(interpreted)))];
      found = lookups;
      lookedUp += 1;
      interpreted = await ask(lookups, LOOKUP_ROUNDS - lookedUp);
    }
    if (lookupsIn(interpreted).length > 0) {
      const rest = actionsOf(interpreted).filter((item) => item.type !== "look_up");
      interpreted = rest.length > 1 ? { type: "several", actions: rest } : rest[0] ?? { type: "clarify", question: "I couldn't find that in your records. Can you tell me a bit more about what you're looking for?" };
    }
  } catch (error) {
    if (error instanceof AiError && error.code === "invalid") {
      logError("interpret_unread", error);
      return { action: { type: "chat", message: conversationalFallback(input.text, input.profile.currency) }, context, cue, unread: "invalid" };
    }
    // "spent 18 on QA r12 undo" says everything needed to save it, so a model that's down or slow
    // doesn't stop it: its card is shown by rule, under Misc when the item names no category.
    const ruled = log?.named && error instanceof AiError && (error.code === "unavailable" || error.code === "timeout" || error.code === "rate_limit") ? simpleLogAction(log, log.category ?? "Misc", today) : null;
    if (ruled) {
      logError("interpret_outage_ruled", error);
      return { action: ruled, context, cue };
    }
    // While a payment question is open, its buttons still work without the model, so the turn can carry on.
    if (error instanceof AiError && (error.code === "unavailable" || error.code === "timeout" || error.code === "account") && input.waiting?.current) {
      logError("interpret_outage", error);
      return { action: { type: "chat", message: conversationalFallback(input.text, input.profile.currency) }, context, cue, unread: error.code === "account" ? "account" : "outage" };
    }
    throw error;
  }
  const followed = interpreted.type === "several" ? interpreted : applyFollowUp(input.text, interpreted, context, categories);
  // Their own words decide the currency: this message, or the last couple they sent just before it.
  // A short spend read by rules already took its currency from their words ("netflix $15" is dollars).
  const action = fromRules ? followed : keepToStatedCurrency(followed, wordsForCurrency(input.text, ownHistory, input.now), input.profile.currency);
  return { action, context, cue, lookedUp, found };
}

/**
 * History without a crisis message, the reply to it, or any reply checking on
 * their safety. Left in, every later reply asks after their safety again, even
 * once they've said they're fine. What they say now always reaches the model.
 */
export function withoutCrisis(history: ChatMessageRecord[]): ChatMessageRecord[] {
  const kept: ChatMessageRecord[] = [];
  let skipReply = false;
  for (const item of history) {
    if (item.role === "user" && soundsLikeCrisis(item.body)) { skipReply = true; continue; }
    if (item.role === "assistant" && (skipReply || item.intent === "chat:crisis" || checksOnSafety(item.body))) { skipReply = false; continue; }
    skipReply = false;
    kept.push(item);
  }
  return kept;
}

/** Lookup rounds a turn may take before the model has to answer. */
const LOOKUP_ROUNDS = 2;

/** The lookups the model asked for, alone or among several actions. */
function lookupsIn(action: InterpretedAction): LookupQuery[] {
  return actionsOf(action).flatMap((item) => item.type === "look_up" ? item.queries : []).slice(0, 3);
}

/** What the voice needs to hold a natural conversation without drifting from money. */
export type ChatCue = {
  /** 1 for the first off-topic message in a row, 2 for the second, and so on. */
  offTopicTurn: number;
  history: { role: "user" | "assistant"; body: string }[];
  snapshot: string;
  /** What the Accounts page lists under Needs attention, or null when the ledger can't say. */
  attention?: AttentionSummary | null;
};

/** Assistant replies in a row, newest first, that were off-topic chat. */
export function offTopicStreak(history: ChatMessageRecord[]): number {
  let streak = 0;
  for (const message of [...history].reverse()) {
    if (message.role !== "assistant") continue;
    if (message.intent !== "chat:other") break;
    streak += 1;
  }
  return streak;
}

/** Words that mean the person is asking about their accounts or what's left to do, so the Needs attention count is worth saying. */
const ACCOUNTS_ASK = /\b(?:accounts?|attention|balances?|sort(?:ed|ing)?|to-?do|anything (?:else|left)|what(?:'s| is) (?:left|pending|waiting)|needs? (?:doing|me|sorting))\b/i;

/** Whether this message asks about accounts or what's left to do. Otherwise the Needs attention count stays out of chat, so it isn't repeated every reply. */
export function asksAboutAccounts(text: string): boolean {
  return ACCOUNTS_ASK.test(text);
}

function snapshotLine({ transactions, attention }: { transactions: TransactionRecord[]; attention: AttentionSummary | null }, profile: UserProfile, now: Date, text = ""): string {
  const today = zonedYmd(now, profile.timezone);
  const expenses = transactions.filter(
    (item) => item.status === "active" && isSpending(item) && item.currency === profile.currency,
  );
  const sum = (rows: TransactionRecord[]) => rows.reduce((total, item) => total + toMinor(item.amount), 0);
  const todayRows = expenses.filter((item) => item.transactionDate === today);
  // Money put aside today was logged, but it isn't spending.
  const asideToday = sum(transactions.filter((item) => item.status === "active" && item.type === "expense" && !isSpending(item) && item.currency === profile.currency && item.transactionDate === today));
  const aside = asideToday > 0 ? `${formatMinor(asideToday, profile.currency)} put aside today` : "";
  const month = expenses.filter((item) => item.transactionDate.startsWith(today.slice(0, 7)));
  const todayText = todayRows.length
    ? `${formatMinor(sum(todayRows), profile.currency)} spent today across ${todayRows.length} expenses${aside ? `, and ${aside}` : ""}`
    : aside ? `nothing spent today yet, ${aside}` : "nothing logged today yet";
  return `Today: ${todayText}. This month so far: ${formatMinor(sum(month), profile.currency)} spent.${attention && asksAboutAccounts(text) ? ` ${attentionLine(attention)}` : ""}`;
}

/** What the Accounts page lists under Needs attention, in words Alfred can repeat. */
export function attentionLine(attention: AttentionSummary): string {
  if (attention.total === 0) return "Nothing on the Accounts page needs attention.";
  const reasons = [
    attention.review ? `${attention.review} waiting for a category` : "",
    attention.unassigned ? `${attention.unassigned} with no account assigned` : "",
    attention.hold ? `${attention.hold} on hold` : "",
  ].filter(Boolean);
  return `${attention.total} ${attention.total === 1 ? "movement needs" : "movements need"} attention on the Accounts page (${reasons.join(", ")}).`;
}

/** A team announcement reads as news from the team, with its title, so Alfred can talk about it. */
export function historyBody(item: Pick<ChatMessageRecord, "body" | "teamAnnouncement">): string {
  return item.teamAnnouncement ? `News from the Alfred team, “${item.teamAnnouncement.title}”: ${item.body}` : item.body;
}
