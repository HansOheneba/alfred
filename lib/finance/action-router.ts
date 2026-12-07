import { DatabaseError } from "@/lib/errors";
import type { MilestoneNote } from "@/lib/milestones/progress";
import type { CheckinSource } from "@/lib/milestones/store";
import { sourceName } from "@/lib/bank/parse";
import type { BillStore } from "@/lib/finance/bills";
import { handleBillManagement, executeBillManagement } from "@/lib/finance/bill-management";
import { handleAccountManagement, executeAccountManagement, type AccountManagementStore } from "@/lib/accounts/management";
import { handlePreferenceManagement, executePreferenceManagement, type PreferenceManagementStore } from "@/lib/accounts/preference-management";
import type { ChatChart } from "@/lib/accounts/messages";
import type { InlineButton } from "@/lib/telegram/client";
import { anotherCategoryButtons, askedMerchant, merchantQuestion, rememberedCategory, vagueWord } from "@/lib/finance/merchants";
import { AHEAD_NOT_SAVED, aheadQuestion, withSaidDays } from "@/lib/finance/said-day";
import { LIMITS, type UserProfile } from "@/lib/config";
import { categoryList, isPutAside, isSpending, normalizeCategory, readCategories, resolveCategory, validateCategoryName } from "@/lib/finance/categories";
import type { ConversationContext } from "@/lib/finance/conversation";
import {
  formatDisplayDate,
  formatRange,
  isSaneTransactionDate,
  monthRange,
  resolveQueryRange,
  shiftRangeBack,
  zonedYmd,
  type DateRange,
  type RelativePeriod,
} from "@/lib/finance/dates";
import { overCap } from "@/lib/finance/amount-cap";
import { amountProblem, canonicalizeAmount, formatMinor, overLimitReply, toMinor } from "@/lib/finance/money";
import { budgetMath } from "@/lib/finance/budgets";
import { budgetCategory, budgetLine, monthWord, saveBudgetFor } from "@/lib/finance/budget-save";
import { spokenMoney } from "@/lib/finance/spoken-money";
import { REMOVE_NOTE, removeQuestion } from "@/lib/finance/remove-copy";
import { chartSummary, drawChart } from "@/lib/finance/charts";
import { buildInsights } from "@/lib/finance/insights";
import { monthCard } from "@/lib/finance/month-card";
import type { BankBalance } from "@/lib/bank/store";
import { findPerson, loanBalances, owedBy, oweTo, personKey, type LoanStore } from "@/lib/finance/loans";
import type { LearningLog } from "@/lib/learning/log";
import { fileAndAskNext, type MovementSorter, type SortOutcome } from "@/lib/conversation/sorting";
import type { Progress } from "@/lib/conversation/steps";
import type { NotebookStore } from "@/lib/notebook/store";
import type { PeopleStore } from "@/lib/people/store";
import { addContribution, matchGoals } from "@/lib/finance/savings";
import type { FinanceAction, LogCardPayload, PendingPayload, ProposedLabel } from "@/lib/finance/schemas";
import { amountSchema, offeredActions, pendingPayloadSchema } from "@/lib/finance/schemas";
import { closeReplacedCards } from "@/lib/finance/replaced-cards";
import {
  inRange,
  largestExpenses,
  netByCurrency,
  totalsByCategory,
  totalsByCurrency,
} from "@/lib/finance/summaries";
import { readReportingTransactions, type FinanceStore } from "@/lib/finance/store";
import {
  describeCandidates,
  findCandidates,
  inOwnCurrency,
  normalizeDrafts,
  writeTransactions,
} from "@/lib/finance/transactions";
import { ratesInto } from "@/lib/money/convert";
import type { BudgetRecord, TransactionDraft, TransactionRecord } from "@/lib/finance/types";
import {
  BALANCE_DISCLAIMER,
  formatBudgetLine,
  formatCategoryLines,
  formatGoal,
  formatMoneyAmount,
  formatMoneyLines,
  formatRangeLabel,
  formatSaved,
  helpText,
  oneLine,
  safeChatReply,
  safeClarification,
  spokenPeriod,
  unknownCategoryMessage,
} from "@/lib/telegram/messages";

/** One payment just written, read back from the write itself, never from a reply's wording. */
/**
 * What a save wrote, for the line under the reply. A budget's receipt carries
 * `budget` (transactionId is its budget id), with the amount it had before so
 * Undo can put it back, or null when it's new.
 */
export type SaveReceipt = { transactionId: string; item: string; amount: string; currency: string; category: string; date: string; budget?: { period: string; previous: string | null } };

function budgetReceipt(budget: BudgetRecord, previous: string | null): SaveReceipt {
  return { transactionId: budget.budgetId, item: budgetLine(budget), amount: budget.amount, currency: budget.currency, category: budget.category, date: budget.period, budget: { period: budget.period, previous } };
}

export type Delivery = DeliveryBody & { chart?: ChatChart; receipts?: SaveReceipt[]; buttons?: InlineButton[][] };

export function receiptsOf(saved: TransactionRecord[]): SaveReceipt[] {
  return saved.map((row) => ({ transactionId: row.transactionId, item: row.description, amount: row.amount, currency: row.currency, category: row.category, date: row.transactionDate }));
}

/** Below this many earlier payments of a kind, "usual" isn't known yet, so only a very large amount asks. */
const USUAL_AFTER = 3;
/** Ten times their biggest earlier payment of that kind. */
const BIG_FACTOR = 10;
/** A budget a hundred times their biggest month of spending. */
const BUDGET_BIG_FACTOR = 100;
/** With too little history to go on: a million in their currency. */
const BIG_WITHOUT_HISTORY_MINOR = 100_000_000;

/**
 * The drafts far bigger than this person usually records: over ten times their biggest earlier payment of the
 * same kind and currency, or a million or more before there's enough history. A slip like an extra zero then
 * gets a Yes/No card instead of saving on its own.
 */
export function unusuallyBig(drafts: TransactionDraft[], saved: TransactionRecord[]): TransactionDraft[] {
  return drafts.filter((draft) => {
    const minor = toMinor(draft.amount);
    const earlier = saved.filter((row) => row.status === "active" && row.type === draft.transactionType && row.currency === draft.currency).map((row) => toMinor(row.amount));
    if (earlier.length < USUAL_AFTER) return minor >= BIG_WITHOUT_HISTORY_MINOR;
    return minor > Math.max(...earlier) * BIG_FACTOR;
  });
}

/** The card's question when an amount is far above their usual: the size is the thing to check. */
const BIG_QUESTION = "That's far more than you usually record. Is the amount right?";

/**
 * A budget far above what they spend: over a hundred times their biggest month of spending in that currency
 * (a budget can sensibly be well above a quiet month), or a million or more before there's enough history.
 * Like a payment, it gets a Yes/No card instead of saving.
 */
export function unusuallyBigBudget(amount: string, currency: string, saved: TransactionRecord[]): boolean {
  const months = new Map<string, number>();
  let count = 0;
  for (const row of saved) {
    if (row.status !== "active" || row.type !== "expense" || row.currency !== currency) continue;
    count += 1;
    const month = row.transactionDate.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + toMinor(row.amount));
  }
  const minor = toMinor(amount);
  return count < USUAL_AFTER ? minor >= BIG_WITHOUT_HISTORY_MINOR : minor > Math.max(...months.values()) * BUDGET_BIG_FACTOR;
}

type DeliveryBody =
  | { kind: "text"; text: string; context?: ConversationContext }
  | { kind: "confirm"; text: string; actionId: string; context?: ConversationContext };

export type ActionContext = {
  bills?: BillStore | null;
  accountManagement?: AccountManagementStore | null;
  preferences?: PreferenceManagementStore | null;
  profile: UserProfile;
  store: FinanceStore;
  now: Date;
  updateId: number;
  chatId: number;
  confirmTransactions: "auto" | "always";
  /** The turn is text read from a screenshot, which could carry words someone else wrote. */
  fromScreenshot?: boolean;
  /** The picture this turn's words were read from, for the model to look at on this turn only. */
  picture?: { mime: string; base64: string } | null;
  /** What they wrote this turn, so a vague word asks only when it's their only clue. */
  said?: string;
  /** The browser the message came from: automated logging is set up from an iPhone. */
  userAgent?: string | null;
  pendingTtlMs: number;
  createId: () => string;
  createActionId: () => string;
  conversation?: ConversationContext | null;
  /** Money lent out. Loan actions say they're unavailable without it. */
  loans?: LoanStore | null;
  /** Today's exchange rates (tests pass their own); defaults to the live rates. */
  rates?: (target: string, sources: string[]) => Promise<Record<string, number> | null>;
  /** What the person told Alfred about people. */
  people?: PeopleStore | null;
  /** Everyone named in the person's bank texts, so "Grace" can mean Grace Oppong. */
  payeeNames?: () => Promise<string[]>;
  /** The person's bank texts: ignoring an account, and the balances they report. */
  bank?: BankAccess | null;
  /** What Alfred has learnt about the person. */
  notebook?: NotebookStore | null;
  /** Files confirmed labels on captured payments and says what changed. Labels need the bank texts, so this is unset without them. */
  /** Web chat: "Always for …" was on, so an answer may remember the payee. */
  rememberPayee?: boolean;
  labelPayments?: ((items: { bankMessageId: string; label: ProposedLabel }[]) => Promise<string>) | null;
  /** Where corrections and turn traces are kept, for learning and measuring. */
  learning?: LearningLog | null;
  /** The Accounts page's Needs attention list, sorted in chat a merchant at a time. */
  sorting?: MovementSorter | null;
  /** Hears what Alfred is doing, for the live step shown while a reply is worked out. */
  progress?: Progress | null;
  /** Stamps today for Milestones (a confirmed log, or "nothing to log"); the card to show, if any. */
  checkIn?: ((source: CheckinSource) => Promise<MilestoneNote | null>) | null;
};

export type BankAccess = {
  /** Leaves an account's texts out from now on, noting why; returns how many waiting payments from it were skipped. */
  ignoreAccount: ((account: string, note: string) => Promise<number>) | null;
  balances(): Promise<BankBalance[]>;
  /** Bank payments still waiting for a category; they aren't in spending totals until labelled. */
  waiting?(): Promise<{ direction: "in" | "out"; amount: string; currency: string; occurredAt: string }[]>;
};

/** What an offer runs straight through, so its own rule decides whether to ask. */
const SAVED_BY_RULE = new Set<FinanceAction["type"]>(["create_transaction", "set_budget"]);

/**
 * The action a reply is really shown as: a question offering one spend, money in or budget is
 * handled as that action, with its own card, so the reply is filed under that action too and a
 * typed yes finds the card. Any other action is shown as itself.
 */
export function shownAs(action: FinanceAction): FinanceAction {
  if (action.type !== "clarify") return action;
  const offered = offeredActions(action.offer);
  return offered.length === 1 && SAVED_BY_RULE.has(offered[0].type) && !asksEitherOr(safeClarification(action.question)) ? offered[0] : action;
}

export async function handleAction(action: FinanceAction, ctx: ActionContext): Promise<Delivery> {
  switch (action.type) {
    case "get_bills": case "create_bill": case "update_bill": case "set_bill_active": case "delete_bill":
      return handleBillManagement(action, ctx);
    case "get_accounts": case "create_account": case "update_account":
      return handleAccountManagement(action, ctx);
    case "read_settings": case "update_profile_settings": case "update_reminder_settings": case "update_notification_settings":
      return handlePreferenceManagement(action, ctx);
    case "help":
      return { kind: "text", text: helpText(ctx.profile) };
    // Lookups are answered inside the turn; one that reaches here found nothing more to do.
    case "look_up":
      return { kind: "text", text: "I couldn't find that in your records. Can you tell me a bit more about what you're looking for?" };
    case "clarify": {
      // A question that offers something specific carries it, so a yes does exactly that.
      const offered = offeredActions(action.offer);
      const question = safeClarification(action.question);
      // Yes or No can't answer "this or that?", so that kind of question stays plain text.
      if (offered.length === 0 || asksEitherOr(question)) return { kind: "text", text: question };
      // A spend, money in or a budget follows the same rule however the model put it: a spend or money in always
      // shows its own card, a budget asks only when it always would. A question about it never decides that.
      if (shownAs(action) !== action) return handleAction(offered[0], ctx);
      return saveConfirmation(ctx, question, { type: "offer", originUpdateId: String(ctx.updateId), actions: offered });
    }
    case "chat":
      return { kind: "text", text: safeChatReply(action.message) };
    case "create_transaction":
      return createTransactions(action, ctx);
    case "get_spending_summary":
      return spendingSummary(action, ctx);
    case "get_income_summary":
      return incomeSummary(action, ctx);
    case "show_chart":
      return showChart(action, ctx);
    case "get_financial_overview":
      return overview(action, ctx);
    case "get_insights":
      return insights(action, ctx);
    case "remember_person":
      return rememberPerson(action, ctx);
    case "ignore_account":
      return ignoreAccountAction(action, ctx);
    case "remember_about_me":
      return rememberAboutMe(action, ctx);
    case "forget_person":
      return forgetPerson(action, ctx);
    case "get_loans":
      return loansOwed(action, ctx);
    case "record_loan":
      return recordLoan(action, ctx);
    case "get_transaction_history":
      return history(action, ctx);
    case "get_categories":
      return getCategories(action, ctx);
    case "create_category":
      return createCategory(action, ctx);
    case "delete_budget":
      return deleteBudget(action, ctx);
    case "set_budget":
      return setBudget(action, ctx);
    case "get_budget_status":
      return budgetStatus(action, ctx);
    case "create_savings_goal":
      return createGoal(action, ctx);
    case "update_savings_goal":
      return updateGoal(action, ctx);
    case "correct_transaction":
      return correctTransaction(action, ctx);
    case "delete_transaction":
      return deleteTransaction(action, ctx);
    default:
      return { kind: "text", text: "I couldn't match that to something I can do." };
  }
}

export async function executeConfirmed(
  payload: PendingPayload,
  ctx: ActionContext,
): Promise<{ text: string; context?: ConversationContext; receipts?: SaveReceipt[] }> {
  const userId = ctx.profile.profileId;
  if (payload.type === "create_bill" || payload.type === "update_bill" || payload.type === "set_bill_active" || payload.type === "delete_bill") return executeBillManagement(payload, ctx);
  if (payload.type === "create_account" || payload.type === "update_account") return executeAccountManagement(payload, ctx);
  if (payload.type === "update_profile_settings" || payload.type === "update_reminder_settings" || payload.type === "update_notification_settings") return executePreferenceManagement(payload, ctx);
  if (payload.type === "offer") return { text: "That offer is settled in the conversation. Nothing was changed." };
  if (payload.type === "before_log") return { text: "That question is settled in the conversation. Nothing was changed." };
  if (payload.type === "file_movements") return { text: await fileGroup(ctx, payload.groupId, payload.status === "confirmed" ? { status: "confirmed", category: payload.category ?? "Misc" } : { status: payload.status }) };
  if (payload.type === "label_payments") {
    if (!ctx.labelPayments) return { text: "I can't file bank payments right now. Nothing was changed." };
    return { text: await ctx.labelPayments(payload.items) };
  }
  if (payload.type === "create_transaction") {
    const result = await writeTransactions({
      store: ctx.store,
      userId,
      drafts: payload.transactions,
      sourcePrefix: `update:${payload.originUpdateId}`,
      createId: ctx.createId,
      now: ctx.now,
    });
    return { text: await loggedReply(ctx, result), context: savedContext(ctx, result.succeeded), receipts: receiptsOf(result.succeeded) };
  }
  if (payload.type === "record_loan") {
    if (!ctx.loans) return { text: "I can't track loans right now. Nothing was saved." };
    await ctx.loans.add(userId, {
      person: payload.person,
      kind: payload.direction,
      amount: payload.amount,
      currency: payload.currency,
      occurredAt: new Date(`${payload.date}T12:00:00Z`).toISOString(),
      note: payload.note,
      bankMessageId: null,
    });
    if (payload.direction === "borrowed" || payload.direction === "paid_back") {
      const owing = await oweTo(ctx.loans, userId, payload.person);
      return { text: `Done. ${owing ? `You owe ${payload.person} ${formatMoneyAmount(owing.owe, owing.currency)} in total.` : `You've paid ${payload.person} back in full.`}` };
    }
    const left = await owedBy(ctx.loans, userId, payload.person);
    const owes = left ? `${payload.person} owes you ${formatMoneyAmount(left.owed, left.currency)} in total.` : `${payload.person} has paid you back in full.`;
    return { text: `Done. ${owes}` };
  }
  if (payload.type === "create_category") {
    if (!ctx.store.createCategory) return { text: "I can't create custom categories with this storage connection. Nothing was changed." };
    const custom = await readCategories(ctx.store, userId);
    const checked = validateCategoryName(payload.name, payload.transactionType, custom);
    if (!checked.ok) return { text: `${checked.message} Nothing was changed.` };
    if (payload.budget && payload.transactionType !== "expense") return { text: "Budgets need an expense category. Nothing was changed." };
    const timestamp = ctx.now.toISOString();
    let category;
    try {
      category = await ctx.store.createCategory({
        categoryId: ctx.createId(), userId, name: checked.name, type: payload.transactionType, createdAt: timestamp,
      }, payload.budget ? {
        budgetId: ctx.createId(), userId, category: checked.name, amount: payload.budget.amount,
        currency: payload.budget.currency, period: payload.budget.period, createdAt: timestamp, updatedAt: timestamp,
      } : undefined);
    } catch (error) {
      if (error instanceof DatabaseError && error.sqlState === "23505") return { text: "That category or budget was set while this confirmation was open. Nothing was changed. Ask again to review the current budget." };
      throw error;
    }
    return { text: payload.budget
      ? `Done. ${category.name} is an expense category, with a budget of ${formatMoneyAmount(payload.budget.amount, payload.budget.currency)} for ${monthName(payload.budget.period)}.`
      : `Done. ${category.name} is available as an ${category.type} category.` };
  }
  if (payload.type === "delete_budget") {
    const budget = (await ctx.store.listBudgets(userId)).find(item => item.budgetId === payload.budgetId);
    if (!budget) return { text: "That budget is no longer available. Nothing was changed." };
    if (!sameBudget(budget, payload.expected)) return { text: "That budget changed since I asked. Please ask again so you can review the current budget." };
    const removed = await ctx.store.deleteBudget(userId, payload.budgetId, payload.expected);
    return { text: removed
      ? `Removed your ${budget.category} budget for ${monthName(budget.period)} (${formatMoneyAmount(budget.amount, budget.currency)}). Your transactions are unchanged.`
      : "That budget changed or is no longer available. Nothing was removed." };
  }
  if (payload.type === "set_budget") {
    const saved = await saveBudgetFor(ctx.store, ctx.profile, { category: payload.category, amount: payload.amount, period: payload.period }, ctx.now, ctx.createId);
    if (!saved.ok) return { text: `${saved.message} Nothing was changed.` };
    return { text: `${budgetLine(saved.budget)}.`, receipts: [budgetReceipt(saved.budget, saved.previous)] };
  }
  if (payload.type === "create_savings_goal") {
    const timestamp = ctx.now.toISOString();
    const goal = await ctx.store.appendSavingsGoal({
      goalId: ctx.createId(),
      userId,
      name: payload.name,
      targetAmount: payload.targetAmount,
      currentAmount: payload.currentAmount,
      currency: payload.currency,
      targetDate: payload.targetDate,
      status: "active",
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    return { text: `Savings goal saved.\n${formatGoal(goal)}\nThis tracks the goal. It is not an account balance.` };
  }
  if (payload.type === "update_savings_goal") {
    const goal = (await ctx.store.listSavingsGoals(userId)).find((item) => item.goalId === payload.goalId);
    if (!goal) return { text: "I couldn't find that savings goal anymore. Nothing was changed." };
    const updated = await ctx.store.updateSavingsGoal(userId, goal.goalId, {
      currentAmount: payload.currentAmount,
      targetAmount: payload.targetAmount,
      targetDate: payload.targetDate,
      status: payload.status,
    });
    return { text: `${formatGoal(updated)}\nThis is recorded progress toward the goal, not money moving in a bank account.` };
  }
  if (payload.type === "delete_transaction") {
    const transactions = await ctx.store.listTransactions(userId);
    const target = transactions.find((item) => item.transactionId === payload.transactionId);
    if (!target) return { text: "I couldn't find that transaction. Nothing was changed." };
    if (target.status === "deleted") return { text: "That transaction was already removed from your totals." };
    await ctx.store.updateTransaction(userId, target.transactionId, { status: "deleted" });
    return { text: `Removed ${formatMoneyAmount(target.amount, target.currency)} ${target.description} from your totals.` };
  }
  const transactions = await ctx.store.listTransactions(userId);
  const target = transactions.find((item) => item.transactionId === payload.transactionId && item.status === "active");
  if (!target) return { text: "I couldn't find that active transaction. Nothing was changed." };
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const nextType = payload.changes.transactionType ?? target.type;
  let category = payload.changes.category ?? target.category;
  if (payload.changes.category || payload.changes.transactionType) {
    const normalized = await resolveCategory(ctx.store, userId, category, nextType);
    if (!normalized) return { text: unknownCategoryMessage(nextType) };
    category = normalized;
  }
  if (payload.changes.date && !isSaneTransactionDate(payload.changes.date, today)) {
    return { text: "That date isn't one I can store. Nothing was changed." };
  }
  const updated = await ctx.store.updateTransaction(userId, target.transactionId, {
    amount: payload.changes.amount,
    category,
    description: payload.changes.description,
    date: payload.changes.date,
    transactionType: payload.changes.transactionType,
  });
  return {
    text: `Updated ${formatMoneyAmount(updated.amount, updated.currency)} ${updated.description} (${updated.category}).`,
    context: queryContext(
      { start: updated.transactionDate, end: updated.transactionDate },
      updated.category,
      null,
      updated.transactionId,
      "correction",
    ),
  };
}

type SaveContext = Pick<ActionContext, "store" | "profile" | "now" | "rates" | "createId">;

/** A save as chat makes it: their categories, and their currency at today's rate. */
async function preparedDrafts(action: Extract<FinanceAction, { type: "create_transaction" }>, ctx: Omit<SaveContext, "createId">) {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const normalized = normalizeDrafts(action.transactions, ctx.profile, today, await readCategories(ctx.store, ctx.profile.profileId));
  if (!normalized.ok) return { ok: false as const, message: normalized.message };
  // The currency they paid in, before it's turned into theirs at today's rate.
  const stated = normalized.drafts;
  const drafts = await inOwnCurrency(stated, ctx.profile.currency, ctx.rates ?? ((target, sources) => ratesInto(target, sources)));
  if (!drafts) return { ok: false as const, message: `I couldn’t get today’s rate into ${ctx.profile.currency}, so I didn’t save that. Try again in a moment.` };
  // Each currency has its own ceiling, so a slip like 5 billion cedis is refused here, whichever way it came in.
  const tooMuch = drafts.find((draft) => overCap(draft.amount, draft.currency));
  if (tooMuch) return { ok: false as const, message: overLimitReply(tooMuch.currency) };
  return { ok: true as const, stated, drafts, normalized };
}

/**
 * Saves a payment someone has already said yes to by tapping it, such as
 * "Log 50 on Bolt" in Activity's search: chat's own path, without a Yes/No card.
 * `sourcePrefix` makes a retried tap save once.
 */
export async function saveConfirmedNow(
  action: Extract<FinanceAction, { type: "create_transaction" }>,
  ctx: SaveContext,
  sourcePrefix: string,
): Promise<{ ok: true; saved: TransactionRecord[] } | { ok: false; message: string }> {
  // A tap can't answer "is this from last year?", so a day still to come saves nothing.
  const dated = withSaidDays(action, zonedYmd(ctx.now, ctx.profile.timezone));
  if (dated.ahead) return { ok: false, message: AHEAD_NOT_SAVED };
  const prepared = await preparedDrafts(dated.action, ctx);
  if (!prepared.ok) return prepared;
  const result = await writeTransactions({ store: ctx.store, userId: ctx.profile.profileId, drafts: prepared.drafts, sourcePrefix, createId: ctx.createId, now: ctx.now });
  if (!result.succeeded.length) return { ok: false, message: result.failed[0]?.message ?? "That payment could not be saved." };
  return { ok: true, saved: result.succeeded };
}

async function createTransactions(
  asked: Extract<FinanceAction, { type: "create_transaction" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  // "QA r16 snack on Monday" is QA r16 snack, on Monday, however it was read.
  const { action, ahead } = withSaidDays(asked, today);
  const own = await listOwn(ctx);
  // A merchant that sells more than one kind of thing (Bolt: rides and food) goes under the category
  // they chose for it last time. The first time, Alfred asks, and never makes the merchant a category.
  // A vague word ("bar 20") asks the same way when it's the only clue.
  const custom = await readCategories(ctx.store, ctx.profile.profileId);
  const merchants = action.transactions.map((draft) => draft.transaction_type !== "expense" ? null
    : askedMerchant(draft.description, draft.category) ?? vagueWord(draft.description, custom, ctx.said, action.transactions.length === 1));
  const pending = merchants.some(Boolean) ? await ctx.store.listPendingActions(ctx.profile.profileId) : [];
  const remembered = merchants.map((merchant) => merchant ? rememberedCategory(merchant, own, pending) : null);
  const filed = { ...action, transactions: action.transactions.map((draft, index) => {
    const merchant = merchants[index];
    return merchant ? { ...draft, category: remembered[index] ?? merchant.likely } : draft;
  }) };
  const unasked = merchants.findIndex((merchant, index) => merchant && !remembered[index]);
  const prepared = await preparedDrafts(filed, ctx);
  if (!prepared.ok) return { kind: "text", text: prepared.message };
  const { stated, drafts } = prepared;
  // A day later this year hasn't happened: its card saves it dated last year, or nothing.
  if (ahead) return logCard(ctx, aheadQuestion(ahead), { type: "create_transaction", originUpdateId: String(ctx.updateId), transactions: drafts, ahead: true });
  // Every spend and every income gets a Confirm / Cancel card, however it was said; nothing is saved before Confirm.
  // The card names what's worth checking: the same payment already saved today, or an amount far above their usual.
  const repeats = action.explicit ? alreadySaved(drafts, own) : [];
  const big = unusuallyBig(drafts, own);
  // A merchant Alfred asks about ("Bolt → Transport?") is the card's question, on its own when nothing else needs checking.
  const question = unasked === -1 ? null : merchantQuestion(merchants[unasked]!);
  const plain = !big.length && stated.every((draft) => draft.currency === ctx.profile.currency && draft.date === today);
  const text = repeats.length ? confirmRepeatText(drafts, repeats) : question && plain ? question : confirmCreateText(drafts, big.length > 0, question);
  const card = await logCard(ctx, text, {
    type: "create_transaction",
    originUpdateId: String(ctx.updateId),
    transactions: drafts,
    ...(question ? { asked: unasked } : {}),
  });
  return question && card.kind === "confirm" && !BEFORE_LOG.test(card.text) ? { ...card, buttons: anotherCategoryButtons(card.actionId) } : card;
}

/** The question shown when a new log arrives while an earlier log's card is still open. */
const BEFORE_LOG = /Save it or drop it\?$/;

/** "Tea GH₵20.00", or "Tea GH₵20.00 and Bun GH₵30.00", for the open-card question. */
function logNames(drafts: TransactionDraft[]): string {
  return drafts.map((draft) => `${draft.description} ${formatMoneyAmount(draft.amount, draft.currency)}`).join(" and ");
}

/** The newest log card still open in this chat from an earlier turn, or the question already asking about one. */
async function openLogCard(ctx: ActionContext): Promise<LogCardPayload | Extract<PendingPayload, { type: "before_log" }> | null> {
  const open = (await ctx.store.listPendingActions(ctx.profile.profileId))
    .filter((card) => card.userId === ctx.profile.profileId && card.chatId === String(ctx.chatId) && card.status === "pending"
      && (card.actionType === "create_transaction" || card.actionType === "before_log") && Date.parse(card.expiresAt) > ctx.now.getTime())
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.rowNumber - left.rowNumber);
  for (const card of open) {
    let raw: unknown = null;
    try { raw = JSON.parse(card.payloadJson); } catch { continue; }
    const parsed = pendingPayloadSchema.safeParse(raw);
    if (!parsed.success || parsed.data.originUpdateId === String(ctx.updateId)) continue;
    if (parsed.data.type === "create_transaction" || parsed.data.type === "before_log") return parsed.data;
  }
  return null;
}

/**
 * Shows a log's card. When an earlier log's card is still open in this chat, Alfred asks about that one first
 * ("Before I log Bun GH₵30.00: the Tea GH₵20.00 card is still open. Save it or drop it?") instead of closing it;
 * the answer settles it and then shows this card. A log sent while that question is open joins this card.
 */
async function logCard(ctx: ActionContext, text: string, payload: LogCardPayload): Promise<Delivery> {
  const open = await openLogCard(ctx);
  if (!open) return saveConfirmation(ctx, text, payload);
  const before = open.type === "before_log" ? open.open : open;
  const next: LogCardPayload = open.type === "before_log"
    ? { type: "create_transaction", originUpdateId: payload.originUpdateId, transactions: [...open.next.transactions, ...payload.transactions].slice(0, LIMITS.maxTransactionsPerMessage) }
    : payload;
  return saveConfirmation(ctx, `Before I log ${logNames(next.transactions)}: the ${logNames(before.transactions)} card is still open. Save it or drop it?`, {
    type: "before_log", originUpdateId: payload.originUpdateId, open: before, next, nextText: open.type === "before_log" ? confirmCreateText(next.transactions) : text,
  });
}

/**
 * Answers "Save it or drop it?" about an open log card: Save it saves that log, Drop it saves nothing from it.
 * Either way the new log's own card follows on the same reply.
 */
export async function settleBeforeLog(
  payload: Extract<PendingPayload, { type: "before_log" }>,
  decision: "confirm" | "cancel",
  ctx: ActionContext,
): Promise<{ text: string; context?: ConversationContext; receipts?: SaveReceipt[]; actionId?: string; buttons?: InlineButton[][] }> {
  const settled = decision === "confirm"
    ? await executeConfirmed(payload.open, ctx)
    : { text: `Dropped ${logNames(payload.open.transactions)}. Nothing was saved from it.` };
  const card = await saveConfirmation(ctx, payload.nextText, { ...payload.next, originUpdateId: String(ctx.updateId) });
  if (card.kind !== "confirm") return { ...settled, text: `${settled.text}\n\n${card.text}` };
  return {
    ...settled,
    text: `${settled.text}\n\n${payload.nextText}`,
    actionId: card.actionId,
    ...(payload.next.asked !== undefined ? { buttons: anotherCategoryButtons(card.actionId) } : {}),
  };
}

async function loggedReply(
  ctx: ActionContext,
  result: { succeeded: TransactionRecord[]; failed: { description: string; message: string }[] },
): Promise<string> {
  // Nothing written: say so plainly, with the reason, and offer to try again. Never a saved line.
  if (result.succeeded.length === 0) {
    const reason = result.failed[0]?.message.replace(/\s*(?:Nothing was (?:saved|changed)\.?)\s*$/i, "").trim();
    return [`I couldn't save that${reason ? `: ${reason.replace(/\.$/, "")}` : ""}. Nothing was saved. Send it again and I'll try once more.`].join("");
  }
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const lines = [formatSaved(result.succeeded, today)];
  // Saving and investing aren't spending, so saving only those doesn't quote the month's spending.
  const spent = result.succeeded.filter(isSpending);
  if (spent.length) {
    // Quote the month the payments went into, which isn't this month when they were back-dated.
    const months = [...new Set(spent.map((item) => item.transactionDate.slice(0, 7)))];
    const month = await monthSpendLine(ctx, months.length === 1 ? `${months[0]}-01` : today, months.length === 1 && months[0] !== today.slice(0, 7));
    if (month) lines.push("", month);
  }
  if (result.failed.length > 0) {
    lines.push("", "Not saved:");
    result.failed.forEach((item) => lines.push(`- ${item.description}: ${item.message}`));
  }
  return lines.join("\n");
}

async function monthSpendLine(ctx: ActionContext, today: string, named = false): Promise<string | null> {
  try {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const range = monthRange(year, month);
    const expenses = inRange(await readReportingTransactions(ctx.store,ctx.profile.profileId), {
      userId: ctx.profile.profileId,
      range,
      type: "spending",
    });
    const spent = totalsByCurrency(expenses).find((item) => item.currency === ctx.profile.currency);
    if (!spent) return null;
    const label = named ? new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" }) : "the month";
    return `Your spending for ${label} is now ${formatMinor(spent.minor, spent.currency)}.`;
  } catch {
    return null;
  }
}

function savedContext(ctx: ActionContext, succeeded: TransactionRecord[]): ConversationContext | undefined {
  const latest = succeeded[succeeded.length - 1];
  if (!latest) return undefined;
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const range = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
  return {
    rangeStart: range.start,
    rangeEnd: range.end,
    category: latest.category,
    detail: "total",
    summaryKind: "record",
    transactionId: latest.transactionId,
    pendingActionId: null,
  };
}

async function spendingSummary(
  action: Extract<FinanceAction, { type: "get_spending_summary" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const resolved = resolveRange(action, today);
  if (!resolved.ok) return { kind: "text", text: resolved.message };
  const category = action.category ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, "expense") : null;
  if (action.category && !category) return { kind: "text", text: unknownCategoryMessage("expense") };
  const transactions = await readReportingTransactions(ctx.store,ctx.profile.profileId);
  const detail = action.detail ?? "total";
  if (detail === "comparison") {
    return remember(comparisonText(transactions, ctx, resolved.range, category), queryContext(resolved.range, category, "comparison", null));
  }
  const rows = inRange(transactions, {
    userId: ctx.profile.profileId,
    range: resolved.range,
    type: "spending",
    category: category ?? undefined,
  });
  if (detail === "largest") {
    const when = formatRangeLabel(resolved.range);
    const [first, ...rest] = largestExpenses(rows, 5);
    if (!first) return remember(`No spending recorded for ${when}.`, queryContext(resolved.range, category, "largest", null));
    const what = !category ? "Biggest spend" : isSpending({ type: "expense", category }) ? `Biggest spend on ${category}` : `Biggest amount put into ${category}`;
    const named = first.description.trim().toLowerCase() === first.category.toLowerCase() ? first.category : `${first.description} (${first.category})`;
    const lines = [`${what} (${when}): ${formatMoneyAmount(first.amount, first.currency)} on ${named}, ${formatDisplayDate(first.transactionDate)}.`];
    if (rest.length) lines.push("", "Next biggest:", ...rest.map((item, index) => `${index + 2}. ${oneLine(item)}`));
    const label = category === "Savings" ? "Saved" : category ? `Spent on ${category}` : "Spent";
    lines.push("", `${label} (${when}):`, formatMoneyLines(totalsByCurrency(rows), "No matching expenses."));
    return remember(lines.join("\n"), queryContext(resolved.range, category, "largest", first.transactionId));
  }
  const spoken = await spokenSpend(ctx, resolved.range, rows, category, today, detail);
  const note = category ? null : await waitingNote(ctx, resolved.range);
  const text = note ? `${spoken}\n\n${note}` : spoken;
  return remember(
    text,
    queryContext(resolved.range, category, detail === "by_category" ? "by_category" : "total", rows.length === 1 ? rows[0].transactionId : null),
    category ? undefined : categoryChart(rows, ctx.profile.currency),
  );
}

/**
 * Bank payments out in the range that still wait for a category, which the
 * total leaves out, so a low figure doesn't pass for the whole story.
 */
async function waitingNote(ctx: ActionContext, range: DateRange): Promise<string | null> {
  if (!ctx.bank?.waiting) return null;
  let waiting: Awaited<ReturnType<NonNullable<BankAccess["waiting"]>>>;
  try {
    waiting = await ctx.bank.waiting();
  } catch {
    return null;
  }
  const inPeriod = waiting.filter((item) => {
    if (item.direction !== "out") return false;
    const date = zonedYmd(new Date(item.occurredAt), ctx.profile.timezone);
    return date >= range.start && date <= range.end;
  });
  if (inPeriod.length === 0) return null;
  const totals = new Map<string, number>();
  for (const item of inPeriod) totals.set(item.currency, (totals.get(item.currency) ?? 0) + toMinor(item.amount));
  const amounts = [...totals].map(([currency, minor]) => formatMinor(minor, currency)).join(" and ");
  return inPeriod.length === 1
    ? `1 bank payment (${amounts}) is still waiting for a category and isn't included.`
    : `${inPeriod.length} bank payments (${amounts}) are still waiting for a category and aren't included.`;
}

function queryContext(
  range: DateRange,
  category: string | null,
  detail: ConversationContext["detail"],
  transactionId: string | null,
  summaryKind: ConversationContext["summaryKind"] = "spending",
): ConversationContext {
  return {
    rangeStart: range.start,
    rangeEnd: range.end,
    category,
    detail,
    summaryKind,
    transactionId:transactionId?.startsWith("accounting:") || transactionId?.startsWith("accounting-fee:") ? null : transactionId,
    pendingActionId: null,
  };
}

function remember(text: string, context: ConversationContext, chart?: ChatChart): Delivery {
  return chart ? { kind: "text", text, context, chart } : { kind: "text", text, context };
}

/** A chart the person asked for, drawn from their books; the reply states only figures the chart shows. */
async function showChart(action: Extract<FinanceAction, { type: "show_chart" }>, ctx: ActionContext): Promise<Delivery> {
  const measure = action.measure ?? "spending";
  const type = measure === "income" ? "income" : "expense";
  const category = action.category ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, type) : null;
  if (action.category && !category) return { kind: "text", text: unknownCategoryMessage(type) };
  const drawn = drawChart({
    query: { measure, by: action.by, style: action.style ?? null, compare: action.compare ?? null, category, period: action.period ?? null, month: action.month ?? null, year: action.year ?? null, startDate: action.start_date ?? null, endDate: action.end_date ?? null },
    transactions: await readReportingTransactions(ctx.store, ctx.profile.profileId),
    userId: ctx.profile.profileId, currency: ctx.profile.currency, today: zonedYmd(ctx.now, ctx.profile.timezone),
  });
  if (!drawn.ok) return { kind: "text", text: drawn.message };
  return { kind: "text", text: chartSummary(drawn.chart), chart: drawn.chart };
}

/** Spending by category in the user's main currency, for the chart beside a reply. */
function categoryChart(rows: TransactionRecord[], currency: string): ChatChart | undefined {
  const items = totalsByCategory(rows)
    .filter((item) => item.currency === currency)
    .map((item) => ({ label: item.category, minor: item.minor }));
  return items.length >= 2 ? { kind: "categories", currency, items } : undefined;
}

async function spokenSpend(
  ctx: ActionContext,
  range: DateRange,
  rows: TransactionRecord[],
  category: string | null,
  today: string,
  detail: "total" | "by_category",
): Promise<string> {
  const period = spokenPeriod(range, today);
  if (detail === "by_category" && !category) {
    const groups = totalsByCategory(rows);
    if (groups.length === 0) return `You haven't recorded any spending ${period}.`;
    if (groups.length === 1) {
      const only = groups[0];
      const names = [...new Set(rows.map((item) => item.description))].slice(0, 5);
      const listed = names.length > 0 ? `\n${names.map((name) => `- ${name}`).join("\n")}` : "";
      return `All recorded spending ${period} is ${only.category}: ${formatMinor(only.minor, only.currency)}. Nothing else is recorded.${listed}`;
    }
    const lines = groups.map((group) => `${group.category}: ${formatMinor(group.minor, group.currency)}`);
    return [`Spending ${period}:`, ...lines].join("\n");
  }
  if (rows.length === 0) {
    return category
      ? `You haven't recorded any ${category} spending ${period}.`
      : `You haven't recorded any spending ${period}.`;
  }
  const currency = rows.find((item) => item.currency === ctx.profile.currency)?.currency ?? rows[0].currency;
  const minor = totalsByCurrency(rows).find((item) => item.currency === currency)?.minor ?? 0;
  const money = formatMinor(minor, currency);
  const head = category ? `You've spent ${money} on ${category} ${period}.` : `You've spent ${money} ${period}.`;
  if (!category && period === "this month") {
    const income = inRange(await readReportingTransactions(ctx.store,ctx.profile.profileId), {
      userId: ctx.profile.profileId,
      range,
      type: "income",
    });
    const earned = totalsByCurrency(income).find((item) => item.currency === currency)?.minor ?? 0;
    if (earned > 0) {
      // Spending past what came in is said as the gap, not as a negative "left".
      return earned >= minor
        ? `${head} That leaves ${formatMinor(earned - minor, currency)} of ${formatMinor(earned, currency)}.`
        : `${head} That's ${formatMinor(minor - earned, currency)} more than the ${formatMinor(earned, currency)} that came in ${period}.`;
    }
  }
  if (category && rows.length > 1 && rows.length <= 6) {
    const lines = rows.map((item) => `- ${formatMoneyAmount(item.amount, item.currency)} ${item.description}`);
    return [head, ...lines].join("\n");
  }
  return head;
}

function comparisonText(
  transactions: TransactionRecord[],
  ctx: ActionContext,
  range: DateRange,
  category: string | null,
): string {
  const userId = ctx.profile.profileId;
  const previous = shiftRangeBack(range);
  const currentRows = inRange(transactions, { userId, range, type: "spending", category: category ?? undefined });
  const previousRows = inRange(transactions, {
    userId,
    range: previous,
    type: "spending",
    category: category ?? undefined,
  });
  const currentTotals = totalsByCurrency(currentRows);
  const previousTotals = totalsByCurrency(previousRows);
  const lines = [
    `Spending (${formatRange(range)})`,
    formatMoneyLines(currentTotals, "No matching expenses."),
    "",
    `Previous period (${formatRange(previous)})`,
    formatMoneyLines(previousTotals, "No matching expenses."),
  ];
  const currency = currentTotals[0]?.currency ?? previousTotals[0]?.currency;
  if (currency && currentTotals.length <= 1 && previousTotals.length <= 1) {
    const delta = (currentTotals[0]?.minor ?? 0) - (previousTotals[0]?.minor ?? 0);
    const change =
      delta === 0
        ? "no change"
        : delta > 0
          ? `${formatMinor(delta, currency)} more`
          : `${formatMinor(Math.abs(delta), currency)} less`;
    lines.push("", `Change: ${change}`);
  }
  lines.push("", BALANCE_DISCLAIMER);
  return lines.join("\n");
}

async function incomeSummary(
  action: Extract<FinanceAction, { type: "get_income_summary" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const resolved = resolveRange(action, today);
  if (!resolved.ok) return { kind: "text", text: resolved.message };
  const category = action.category ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, "income") : null;
  if (action.category && !category) return { kind: "text", text: unknownCategoryMessage("income") };
  const rows = inRange(await readReportingTransactions(ctx.store,ctx.profile.profileId), {
    userId: ctx.profile.profileId,
    range: resolved.range,
    type: "income",
    category: category ?? undefined,
  });
  const period = spokenPeriod(resolved.range, today);
  if (rows.length === 0) {
    const empty = category
      ? `You haven't recorded any ${category} income ${period}.`
      : `You haven't recorded any income ${period}.`;
    return remember(empty, queryContext(resolved.range, category, "total", null, "income"));
  }
  const currency = rows.find((item) => item.currency === ctx.profile.currency)?.currency ?? rows[0].currency;
  const minor = totalsByCurrency(rows).find((item) => item.currency === currency)?.minor ?? 0;
  const money = formatMinor(minor, currency);
  const text = category ? `You've received ${money} in ${category} ${period}.` : `You've received ${money} ${period}.`;
  return remember(text, queryContext(resolved.range, category, "total", rows.length === 1 ? rows[0].transactionId : null, "income"));
}

async function overview(
  action: Extract<FinanceAction, { type: "get_financial_overview" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const resolved = resolveRange(action, today);
  if (!resolved.ok) return { kind: "text", text: resolved.message };
  const userId = ctx.profile.profileId;
  const transactions = await readReportingTransactions(ctx.store,ctx.profile.profileId);
  const income = inRange(transactions, { userId, range: resolved.range, type: "income" });
  const expenses = inRange(transactions, { userId, range: resolved.range, type: "spending" });
  const incomeTotals = totalsByCurrency(income);
  const expenseTotals = totalsByCurrency(expenses);
  const lines = [
    `Your money (${formatRangeLabel(resolved.range)})`,
    "",
    "Came in:",
    formatMoneyLines(incomeTotals, "Nothing logged yet."),
    "",
    "Spent:",
    formatMoneyLines(expenseTotals, "Nothing logged yet."),
    "",
    "Left over:",
    formatMoneyLines(netByCurrency(incomeTotals, expenseTotals), "Nothing logged yet."),
  ];
  const categories = formatCategoryLines(totalsByCategory(expenses));
  if (categories.length > 0) lines.push("", "Where it went:", ...categories);
  const budgets = await ctx.store.listBudgets(userId);
  if (budgets.length > 0) {
    lines.push("", "Budgets:");
    budgets.forEach((budget) => lines.push(formatBudgetLine(budget, budgetMath(budget, transactions, ctx.profile.timezone))));
  }
  const goals = await ctx.store.listSavingsGoals(userId);
  if (goals.length > 0) {
    lines.push("", "Savings goals:");
    goals.forEach((goal) => lines.push(formatGoal(goal)));
  }
  const balances = await bankBalanceLines(ctx);
  if (balances.length > 0) {
    const fromTexts = balances[0]?.startsWith("Latest provider message snapshots");
    lines.push("", fromTexts ? "Balances from your latest bank texts:" : "Account balances:", ...balances);
    lines.push("", fromTexts ? "The totals come from recorded transactions; the balances come from your bank texts." : "The totals come from recorded transactions; the balances are the ones your accounts last showed.");
  } else lines.push("", BALANCE_DISCLAIMER);
  // The card is the answer; the lines stay with it, unshown, so Alfred can answer what they ask next.
  const chart = monthCard({ range: resolved.range, today, currency: ctx.profile.currency, income, expenses, transactions, budgets, timeZone: ctx.profile.timezone });
  return { kind: "text", text: lines.join("\n"), chart };
}

/** "• MoMo: GH₵976.98 (Fri 30 Oct, 17:58)" for each account a bank text reported a balance for. */
async function bankBalanceLines(ctx: ActionContext): Promise<string[]> {
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: ctx.profile.timezone });
  const accounts=ctx.store.getAccountBalances ? await ctx.store.getAccountBalances(ctx.profile.profileId,ctx.profile.currency) : null;
  if(accounts) {
    const lines=accounts.accounts.map(({account,snapshot,reconciliation}) => `• ${account.label}: ${snapshot ? `${formatMinor(snapshot.balanceMinor,account.currency)} (${when.format(new Date(snapshot.occurredAt))}; ${reconciliation.status})` : "No reported balance yet"}${account.includeInCash && account.currency===ctx.profile.currency ? "" : "; excluded from this currency's cash total"}`);
    if(accounts.totalMinor!==null) lines.push(`Included cash balance: ${formatMinor(accounts.totalMinor,ctx.profile.currency)} from ${accounts.count} ${accounts.count===1 ? "account" : "accounts"}. Reported snapshots, not live balances or net worth.`);
    else if(accounts.missingCount>0) lines.push(`Included cash balance is unknown: ${accounts.missingCount} of ${accounts.count} included accounts ${accounts.missingCount===1 ? "has" : "have"} no current reported balance. No balance has been estimated.`);
    else lines.push("No accounts are included in this currency's cash total yet.");
    return lines;
  }
  const balances = ctx.bank ? await ctx.bank.balances().catch(() => []) : [];
  if(!balances.length) return [];
  return ["Latest provider message snapshots; real accounts are not reconciled or combined here.",...balances.map((item) => `• ${sourceName(item.source)}: ${formatMoneyAmount(item.balance, ctx.profile.currency)} (${when.format(new Date(item.at))})`)];
}

async function insights(
  action: Extract<FinanceAction, { type: "get_insights" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const resolved = resolveRange(action, today);
  if (!resolved.ok) return { kind: "text", text: resolved.message };
  const userId = ctx.profile.profileId;
  const [transactions, budgets] = await Promise.all([readReportingTransactions(ctx.store,userId), ctx.store.listBudgets(userId)]);
  const lines = buildInsights({
    userId,
    currency: ctx.profile.currency,
    range: resolved.range,
    today,
    transactions,
    budgets,
    timeZone: ctx.profile.timezone,
  });
  const text = [`Insights, ${spokenPeriod(resolved.range, today)}`, ...lines.map((line) => `- ${line}`)].join("\n");
  const expenses = inRange(transactions, { userId, range: resolved.range, type: "spending" });
  return remember(
    text,
    queryContext(resolved.range, null, "by_category", null, "overview"),
    categoryChart(expenses, ctx.profile.currency),
  );
}

async function history(
  action: Extract<FinanceAction, { type: "get_transaction_history" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const resolved = resolveRange(action, today);
  if (!resolved.ok) return { kind: "text", text: resolved.message };
  // "Spending" leaves out money put aside, unless a category such as Savings is named (see inRange).
  const type = action.kind === "spending" ? "expense" as const : action.kind === "income" ? "income" as const : undefined;
  const category = action.category
    ? (type !== "income" ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, "expense") : null)
      ?? (type !== "expense" ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, "income") : null)
    : null;
  if (action.category && !category) {
    return { kind: "text", text: "I don't know that category for income or expenses." };
  }
  const rows = inRange(await listOwn(ctx), {
    userId: ctx.profile.profileId,
    range: resolved.range,
    category: category ?? undefined,
    type: type === "expense" ? "spending" : type,
  }).sort((left, right) => right.transactionDate.localeCompare(left.transactionDate) || right.createdAt.localeCompare(left.createdAt));
  const limit = action.limit ?? 10;
  const shown = rows.slice(0, limit);
  const noun = type === "expense" ? "spending" : type === "income" ? "income" : "transactions";
  if (shown.length === 0) {
    return { kind: "text", text: `No recorded ${noun} from ${formatRangeLabel(resolved.range)}.` };
  }
  const lines = [`${type === "expense" ? "Spending" : type === "income" ? "Income" : "Transactions"} (${formatRangeLabel(resolved.range)}):`];
  shown.forEach((item, index) => lines.push(`${index + 1}. ${oneLine(item)}`));
  if (rows.length > shown.length) lines.push(`${rows.length - shown.length} more not shown.`);
  return { kind: "text", text: lines.join("\n") };
}

async function loansOwed(action: Extract<FinanceAction, { type: "get_loans" }>, ctx: ActionContext): Promise<Delivery> {
  const linked=ctx.store.listLinkedLoans ? await ctx.store.listLinkedLoans(ctx.profile.profileId) : [];
  if (!ctx.loans && !linked.length) return { kind: "text", text: "I can't see loans right now." };
  const balances = ctx.loans ? loanBalances(await ctx.loans.list(ctx.profile.profileId)) : [];
  const linkedText=linked.length ? ["Linked loans, identified by their original payment descriptions:",...linked.map((loan) => `• ${loan.description}: ${formatMinor(loan.outstandingMinor,loan.currency)} outstanding; ${formatMinor(loan.returnedMinor,loan.currency)} principal returned of ${formatMinor(loan.principalMinor,loan.currency)}.`),"These links use exact payment records. Review or link repayments in Accounts."].join("\n") : "";
  if (action.person) {
    const match = findPerson(balances, action.person);
    if (!match) return { kind: "text", text: linkedText ? `I couldn't match ${action.person} to a person-based loan. Linked loans are listed by original payment; I haven't guessed which person each description means.\n\n${linkedText}` : `I don't have any loans with ${action.person} on record.` };
    const lines: string[] = [];
    if (Number(match.lent) > 0) {
      const lent = formatMoneyAmount(match.lent, match.currency);
      if (Number(match.owed) === 0) lines.push(`${match.person} has paid back everything you lent (${lent}).`);
      else {
        const repaid = Number(match.repaid) > 0 ? `, and has paid back ${formatMoneyAmount(match.repaid, match.currency)}` : "";
        lines.push(`${match.person} owes you ${formatMoneyAmount(match.owed, match.currency)}. You lent ${lent} in total${repaid}.`);
      }
    }
    if (Number(match.borrowed) > 0) {
      const borrowed = formatMoneyAmount(match.borrowed, match.currency);
      if (Number(match.owe) === 0) lines.push(`You've paid back everything ${match.person} lent you (${borrowed}).`);
      else {
        const paid = Number(match.paidBack) > 0 ? `, and you've paid back ${formatMoneyAmount(match.paidBack, match.currency)}` : "";
        lines.push(`You owe ${match.person} ${formatMoneyAmount(match.owe, match.currency)}. They lent you ${borrowed} in total${paid}.`);
      }
    }
    if(linked.length) lines.push("Separate linked loans are tracked by original payment in Accounts; no borrower identity has been inferred from those descriptions.");
    return { kind: "text", text: lines.join("\n") };
  }
  const owing = balances.filter((item) => Number(item.owed) > 0);
  const owe = balances.filter((item) => Number(item.owe) > 0).sort((left, right) => Number(right.owe) - Number(left.owe));
  if (owing.length === 0 && owe.length === 0) return { kind: "text", text: linkedText || "No one owes you anything, and you don't owe anyone." };
  const parts: string[] = [];
  if (owing.length > 0) {
    parts.push([`${owing.length === 1 ? "One person owes" : `${owing.length} people owe`} you money:`, ...owing.map((item) => `• ${item.person}: ${formatMoneyAmount(item.owed, item.currency)}`)].join("\n"));
  }
  if (owe.length > 0) parts.push(["You owe:", ...owe.map((item) => `• ${item.person}: ${formatMoneyAmount(item.owe, item.currency)}`)].join("\n"));
  if(linkedText) parts.push(linkedText);
  return { kind: "text", text: parts.join("\n\n") };
}

/** The full name a person goes by in the person's notes or bank texts, for a name or nickname. */
async function knownName(name: string, ctx: ActionContext): Promise<string> {
  const notes = ctx.people ? await ctx.people.list(ctx.profile.profileId) : [];
  const payees = ctx.payeeNames ? await ctx.payeeNames() : [];
  const candidates = [...notes.map((item) => item.name), ...payees].map((full) => ({ name: full, personKey: personKey(full) }));
  return findPerson(candidates, name)?.name ?? name.trim().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/**
 * A note read from a screenshot is asked about first: the picture could carry
 * text someone else wrote, and notes shape every later reply. A Yes runs it again
 * outside the screenshot, so it saves.
 */
function askBeforeNoting(action: Extract<FinanceAction, { type: "remember_person" | "remember_about_me" }>, ctx: ActionContext): Promise<Delivery> | null {
  if (!ctx.fromScreenshot) return null;
  const note = action.note.replace(/[.!\s]+$/, "");
  const question = action.type === "remember_person" ? `Save this note about ${action.name}? “${note}”` : `Save this to your notebook? “${note}”`;
  return saveConfirmation(ctx, question, { type: "offer", originUpdateId: String(ctx.updateId), actions: [action] });
}

async function rememberPerson(action: Extract<FinanceAction, { type: "remember_person" }>, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.people) return { kind: "text", text: "I can't keep notes about people right now." };
  const ask = askBeforeNoting(action, ctx);
  if (ask) return ask;
  const saved = await ctx.people.save(ctx.profile.profileId, { name: await knownName(action.name, ctx), note: action.note });
  return { kind: "text", text: `Noted. ${saved.name}: ${saved.note.replace(/[.!\s]+$/, "")}. I'll keep that in mind when their payments come in.` };
}

async function ignoreAccountAction(action: Extract<FinanceAction, { type: "ignore_account" }>, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.bank?.ignoreAccount) return { kind: "text", text: "I can't change which bank texts I read right now." };
  const account = action.account.slice(-4);
  const note = action.note?.trim() || "Not my money";
  const skipped = await ctx.bank.ignoreAccount(account, note);
  const waiting = skipped > 0 ? ` I've also left out the ${skipped === 1 ? "payment" : `${skipped} payments`} from it that ${skipped === 1 ? "was" : "were"} waiting.` : "";
  return {
    kind: "text",
    text: `Noted in your notebook: “${note.replace(/[.\s]+$/, "")}”. I'll ignore texts from the account ending ${account}, so its money and balance stay out of your books.${waiting} You can change this on the Notebook page.`,
  };
}

async function rememberAboutMe(action: Extract<FinanceAction, { type: "remember_about_me" }>, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.notebook) return { kind: "text", text: "I can't keep notes right now." };
  const ask = askBeforeNoting(action, ctx);
  if (ask) return ask;
  const saved = await ctx.notebook.add(ctx.profile.profileId, { note: action.note });
  return { kind: "text", text: `Noted in your notebook: “${saved.note.replace(/[.!\s]+$/, "")}”. You can see and edit it on the Notebook page.` };
}

async function forgetPerson(action: Extract<FinanceAction, { type: "forget_person" }>, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.people) return { kind: "text", text: "I can't keep notes about people right now." };
  const notes = await ctx.people.list(ctx.profile.profileId);
  const match = findPerson(notes, action.name);
  if (!match) return { kind: "text", text: `I don't have anything noted about ${action.name}.` };
  await ctx.people.remove(ctx.profile.profileId, match.personKey);
  return { kind: "text", text: `Forgotten. I no longer have a note about ${match.name}.` };
}

async function recordLoan(action: Extract<FinanceAction, { type: "record_loan" }>, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.loans) return { kind: "text", text: "I can't track loans right now." };
  // "Debby paid me back" should land on the Deborah Alfred already knows.
  const known = findPerson(loanBalances(await ctx.loans.list(ctx.profile.profileId)), action.person);
  const person = known?.person ?? action.person.trim().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const date = action.date && isSaneTransactionDate(action.date, today) && action.date <= today ? action.date : today;
  const amount = formatMoneyAmount(action.amount, action.currency);
  const on = formatDisplayDate(date);
  const [line, note] = {
    lent: [`Record that you lent ${person} ${amount} on ${on}?`, "It won't count as spending."],
    repaid: [`Record that ${person} paid you back ${amount} on ${on}?`, "It won't count as income."],
    borrowed: [`Record that ${person} lent you ${amount} on ${on}, so you owe them?`, "It won't count as income."],
    paid_back: [`Record that you paid ${person} back ${amount} on ${on}?`, "It won't count as spending."],
  }[action.direction];
  return saveConfirmation(ctx, [line, note].join("\n"), {
    type: "record_loan",
    originUpdateId: String(ctx.updateId),
    direction: action.direction,
    person,
    amount: action.amount,
    currency: action.currency,
    date,
    note: action.note?.trim() ?? "",
  });
}

/** Files a Needs attention group the person said yes to, then asks about the next one. */
async function fileGroup(ctx: ActionContext, groupId: string, outcome: SortOutcome): Promise<string> {
  if (!ctx.sorting) return "I can't reach your Accounts list right now. Nothing was changed.";
  return (await fileAndAskNext(ctx.sorting, ctx.profile.profileId, null, groupId, outcome, `chat-sort-${ctx.updateId}-${groupId}`)).text;
}

/**
 * A budget the person didn't give a currency or month for is in their own
 * currency for this month. The confirmation names both, so a wrong guess is
 * one "no, December" away instead of a question before every budget.
 */
function budgetDefaults(currency: string | null | undefined, period: string | null | undefined, ctx: ActionContext): { currency: string; period: string } {
  return { currency: currency || ctx.profile.currency, period: period || zonedYmd(ctx.now, ctx.profile.timezone).slice(0, 7) };
}

async function getCategories(action: Extract<FinanceAction, { type: "get_categories" }>, ctx: ActionContext): Promise<Delivery> {
  const custom = await readCategories(ctx.store, ctx.profile.profileId);
  const types = action.transaction_type ? [action.transaction_type] : ["expense", "income"] as const;
  return { kind: "text", text: types.map(type => `${type === "expense" ? "Expense" : "Income"} categories: ${categoryList(type, custom).join(", ")}.`).join("\n") };
}

async function createCategory(action: Extract<FinanceAction, { type: "create_category" }>, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.store.createCategory) return { kind: "text", text: "I can't create custom categories with this storage connection." };
  const custom = await readCategories(ctx.store, ctx.profile.profileId);
  const checked = validateCategoryName(action.name, action.transaction_type, custom);
  if (!checked.ok) return { kind: "text", text: checked.message };
  if (action.budget && action.transaction_type !== "expense") return { kind: "text", text: "Budgets need an expense category. Should this be an expense category?" };
  const exists = custom.some(item => item.type === action.transaction_type && item.name.toLowerCase() === checked.name.toLowerCase());
  if (exists && !action.budget) return { kind: "text", text: `${checked.name} is already one of your ${action.transaction_type} categories.` };
  const budget = action.budget ? { amount: action.budget.amount, ...budgetDefaults(action.budget.currency, action.budget.period, ctx) } : null;
  const existingBudget = budget ? (await ctx.store.listBudgets(ctx.profile.profileId)).find(item => item.category === checked.name && item.currency === budget.currency && item.period === budget.period) : null;
  if (existingBudget) return { kind: "text", text: `Your ${checked.name} budget for ${monthName(existingBudget.period)} is already ${formatMoneyAmount(existingBudget.amount, existingBudget.currency)}. Ask me to change that budget if you want a different amount.` };
  const line = budget
    ? `${exists ? "Use" : "Create"} the ${checked.name} expense category and set its budget to ${formatMoneyAmount(budget.amount, budget.currency)} for ${monthName(budget.period)}?`
    : `Create an ${action.transaction_type} category named ${checked.name}?`;
  return saveConfirmation(ctx, line, {
    type: "create_category", originUpdateId: String(ctx.updateId), name: checked.name, transactionType: action.transaction_type, budget,
  });
}

function sameBudget(budget: { category: string; amount: string; currency: string; period: string; updatedAt: string }, expected: { category: string; amount: string; currency: string; period: string; updatedAt: string }): boolean {
  return budget.category === expected.category && budget.amount === expected.amount && budget.currency === expected.currency && budget.period === expected.period && budget.updatedAt === expected.updatedAt;
}

async function deleteBudget(action: Extract<FinanceAction, { type: "delete_budget" }>, ctx: ActionContext): Promise<Delivery> {
  if (!action.budget_id && (!action.category || !action.period || !action.currency)) {
    return { kind: "text", text: "Which category, month and currency is the budget you want to remove?" };
  }
  const category = action.category ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, "expense") : null;
  if (action.category && !category) return { kind: "text", text: unknownCategoryMessage("expense") };
  const matches = (await ctx.store.listBudgets(ctx.profile.profileId)).filter(item =>
    (!action.budget_id || item.budgetId === action.budget_id) && (!category || item.category === category)
    && (!action.period || item.period === action.period) && (!action.currency || item.currency === action.currency));
  if (matches.length !== 1) return { kind: "text", text: matches.length ? "More than one budget matches. Which exact budget should I remove?" : "I couldn't find that budget. Nothing was changed." };
  const budget = matches[0];
  return saveConfirmation(ctx, `Remove your ${budget.category} budget of ${formatMoneyAmount(budget.amount, budget.currency)} for ${monthName(budget.period)}? Your transactions will stay as they are.`, {
    type: "delete_budget", originUpdateId: String(ctx.updateId), budgetId: budget.budgetId,
    expected: { category: budget.category, amount: budget.amount, currency: budget.currency, period: budget.period, updatedAt: budget.updatedAt },
  });
}

async function setBudget(
  action: Extract<FinanceAction, { type: "set_budget" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const { period } = budgetDefaults(null, action.period, ctx);
  const custom = await readCategories(ctx.store, ctx.profile.profileId);
  // A budget for a category they don't have yet: Alfred makes the category and saves the budget, like any
  // other budget, with Undo under it. Money in never gets one.
  const asked = budgetCategory(action.category, custom);
  // Investing isn't spending: it has a category but never a budget.
  if (!asked.ok && normalizeCategory(action.category, "expense", custom)) return { kind: "text", text: asked.message };
  if (!asked.ok && !normalizeCategory(action.category, "income", custom)) {
    return budgetWithNewCategory(action.category, action.amount, period, ctx);
  }
  // A budget far above what they spend asks first, naming why.
  const plain = canonicalizeAmount(action.amount);
  const named = budgetCategory(action.category, custom);
  if (plain && overCap(plain, ctx.profile.currency)) return { kind: "text", text: overLimitReply(ctx.profile.currency, true) };
  // When saves are always asked about (a repaired amount such as "5oo" sets this), a budget is too.
  const big = plain && named.ok && unusuallyBigBudget(plain, ctx.profile.currency, await listOwn(ctx));
  // A category that already has a budget that month is never replaced without asking.
  const existing = plain && named.ok ? (await ctx.store.listBudgets(ctx.profile.profileId))
    .find((item) => item.period === period && item.category === named.name && item.currency === ctx.profile.currency) : undefined;
  if (plain && named.ok && existing) {
    if (canonicalizeAmount(existing.amount) === plain) return { kind: "text", text: `Your ${named.name} budget for ${monthWord(period)} is already ${spokenMoney(plain, ctx.profile.currency)}.` };
    return saveConfirmation(ctx, `${big ? `${BIG_QUESTION}\n` : ""}You already have a ${named.name} budget of ${spokenMoney(existing.amount, existing.currency)} for ${monthWord(period)}. Change it to ${spokenMoney(plain, ctx.profile.currency)}?`, {
      type: "set_budget", originUpdateId: String(ctx.updateId), category: named.name, amount: plain, currency: ctx.profile.currency, period,
    });
  }
  if (plain && named.ok && (big || ctx.confirmTransactions === "always")) {
    return saveConfirmation(ctx, `${big ? `${BIG_QUESTION}\n` : ""}Set the ${named.name} budget to ${formatMoneyAmount(plain, ctx.profile.currency)} for ${monthName(period)}?`, {
      type: "set_budget", originUpdateId: String(ctx.updateId), category: named.name, amount: plain, currency: ctx.profile.currency, period,
    });
  }
  // Saved straight away, the same way the Budgets sheet saves; the line under the reply has Undo.
  const saved = await saveBudgetFor(ctx.store, ctx.profile, { category: action.category, amount: action.amount, period }, ctx.now, ctx.createId);
  if (!saved.ok) return { kind: "text", text: saved.message };
  return { kind: "text", text: `${budgetLine(saved.budget)}.`, receipts: [budgetReceipt(saved.budget, saved.previous)] };
}

/** A new spending category and its budget, saved together straight away. */
async function budgetWithNewCategory(name: string, amount: string, period: string, ctx: ActionContext): Promise<Delivery> {
  if (!ctx.store.createCategory) return { kind: "text", text: "I can't create custom categories with this storage connection." };
  const userId = ctx.profile.profileId;
  const checked = validateCategoryName(name, "expense", await readCategories(ctx.store, userId));
  if (!checked.ok) return { kind: "text", text: checked.message };
  const plain = canonicalizeAmount(amount);
  if (!plain || !amountSchema.safeParse(plain).success) return { kind: "text", text: amountProblem(amount, ctx.profile.currency) };
  if (overCap(plain, ctx.profile.currency)) return { kind: "text", text: overLimitReply(ctx.profile.currency, true) };
  const big = unusuallyBigBudget(plain, ctx.profile.currency, await listOwn(ctx));
  if (big || ctx.confirmTransactions === "always") {
    return saveConfirmation(ctx, `${big ? `${BIG_QUESTION}\n` : ""}Set the ${checked.name} budget to ${formatMoneyAmount(plain, ctx.profile.currency)} for ${monthName(period)}?`, {
      type: "create_category", originUpdateId: String(ctx.updateId), name: checked.name, transactionType: "expense", budget: { amount: plain, currency: ctx.profile.currency, period },
    });
  }
  const timestamp = ctx.now.toISOString();
  const row = { budgetId: ctx.createId(), userId, category: checked.name, amount: plain, currency: ctx.profile.currency, period, createdAt: timestamp, updatedAt: timestamp };
  try {
    await ctx.store.createCategory({ categoryId: ctx.createId(), userId, name: checked.name, type: "expense", createdAt: timestamp }, row);
  } catch (error) {
    if (error instanceof DatabaseError && error.sqlState === "23505") return setBudget({ type: "set_budget", category: checked.name, amount: plain, period }, ctx);
    throw error;
  }
  const budget = (await ctx.store.listBudgets(userId)).find((item) => item.budgetId === row.budgetId);
  if (!budget) return { kind: "text", text: `${budgetLine(row)}.` };
  return { kind: "text", text: `${budgetLine(budget)}.`, receipts: [budgetReceipt(budget, null)] };
}

function monthName(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

async function budgetStatus(
  action: Extract<FinanceAction, { type: "get_budget_status" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const period = action.period ?? today.slice(0, 7);
  const periodPhrase = period === today.slice(0, 7) ? "this month" : period;
  const category = action.category ? await resolveCategory(ctx.store, ctx.profile.profileId, action.category, "expense") : null;
  if (action.category && !category) return { kind: "text", text: unknownCategoryMessage("expense") };
  const userId = ctx.profile.profileId;
  const budgets = (await ctx.store.listBudgets(userId)).filter(
    (budget) => budget.period === period && (!category || budget.category === category),
  );
  if (budgets.length === 0) {
    const missing = category
      ? `There's no ${category} budget set for ${periodPhrase}.`
      : `There's no budget set for ${periodPhrase}.`;
    return { kind: "text", text: missing };
  }
  const transactions = await readReportingTransactions(ctx.store,userId);
  if (budgets.length === 1) {
    const budget = budgets[0];
    const math = budgetMath(budget, transactions, ctx.profile.timezone);
    const text =
      math.remainingMinor < 0
        ? `You're ${formatMinor(Math.abs(math.remainingMinor), budget.currency)} over your ${budget.category} budget for ${periodPhrase}.`
        : `You have ${formatMinor(math.remainingMinor, budget.currency)} left in your ${budget.category} budget for ${periodPhrase}.`;
    const range = monthRange(Number(period.slice(0, 4)), Number(period.slice(5, 7)));
    return remember(text, queryContext(range, budget.category, "total", null, "budget"));
  }
  const lines = budgets.map((budget) => formatBudgetLine(budget, budgetMath(budget, transactions, ctx.profile.timezone)));
  const range = monthRange(Number(period.slice(0, 4)), Number(period.slice(5, 7)));
  return remember(lines.join("\n"), queryContext(range, category, "total", null, "budget"));
}

async function createGoal(
  action: Extract<FinanceAction, { type: "create_savings_goal" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const name = action.name.trim();
  const current = action.current_amount ?? "0.00";
  const lines = [
    `Create a savings goal "${name}"?`,
    `Target: ${formatMoneyAmount(action.target_amount, action.currency)}`,
    `Saved so far: ${formatMoneyAmount(current, action.currency)}`,
  ];
  if (action.target_date) lines.push(`By: ${formatDisplayDate(action.target_date)}`);
  return saveConfirmation(ctx, lines.join("\n"), {
    type: "create_savings_goal",
    originUpdateId: String(ctx.updateId),
    name,
    targetAmount: action.target_amount,
    currentAmount: current,
    currency: action.currency,
    targetDate: action.target_date ?? "",
  });
}

async function updateGoal(
  action: Extract<FinanceAction, { type: "update_savings_goal" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const goals = await ctx.store.listSavingsGoals(ctx.profile.profileId);
  const matches = matchGoals(goals, { goalId: action.goal_id, name: action.name });
  if (matches.length === 0) return { kind: "text", text: "I couldn't find that savings goal." };
  if (matches.length > 1) {
    return {
      kind: "text",
      text: `Which goal do you mean?\n${matches.map((goal) => goal.name).join("\n")}`,
    };
  }
  const goal = matches[0];
  const currentAmount = action.contribution
    ? addContribution(goal.currentAmount, action.contribution)
    : (action.set_current_amount ?? goal.currentAmount);
  const next = {
    currentAmount,
    targetAmount: action.target_amount ?? goal.targetAmount,
    targetDate: action.target_date ?? goal.targetDate,
    status: action.status ?? (goal.status === "completed" ? "completed" : "active"),
  } as const;
  const money = (value: string) => formatMoneyAmount(value, goal.currency);
  const changes: string[] = [];
  if (next.currentAmount !== goal.currentAmount) changes.push(`Saved: ${money(goal.currentAmount)} → ${money(next.currentAmount)}`);
  if (next.targetAmount !== goal.targetAmount) changes.push(`Target: ${money(goal.targetAmount)} → ${money(next.targetAmount)}`);
  if (next.targetDate !== goal.targetDate) changes.push(`By: ${next.targetDate ? formatDisplayDate(next.targetDate) : "no date"}`);
  if (next.status !== goal.status) changes.push(`Status: ${goal.status} → ${next.status}`);
  if (changes.length === 0) return { kind: "text", text: "That goal already looks like that. What should I change?" };
  return saveConfirmation(ctx, [`Update "${goal.name}"?`, ...changes].join("\n"), {
    type: "update_savings_goal",
    originUpdateId: String(ctx.updateId),
    goalId: goal.goalId,
    ...next,
  });
}

async function correctTransaction(
  action: Extract<FinanceAction, { type: "correct_transaction" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const transactions = await listOwn(ctx);
  const transactionId = action.transaction_id ?? (action.description_query ? null : ctx.conversation?.transactionId ?? null);
  const matches = findCandidates(transactions, {
    transactionId,
    descriptionQuery: action.description_query,
  });
  if (matches.length === 0) return { kind: "text", text: "I couldn't find one matching transaction." };
  if (matches.length > 1) return { kind: "text", text: describeCandidates(matches) };
  const target = matches[0];
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const changes: {
    amount?: string;
    category?: string;
    description?: string;
    date?: string;
    transactionType?: "income" | "expense";
  } = {};
  if (action.changes.amount && action.changes.amount !== target.amount) changes.amount = action.changes.amount;
  if (action.changes.description && action.changes.description !== target.description) {
    changes.description = action.changes.description;
  }
  if (action.changes.date && action.changes.date !== target.transactionDate) {
    if (!isSaneTransactionDate(action.changes.date, today)) {
      return { kind: "text", text: "That date isn't one I can store." };
    }
    changes.date = action.changes.date;
  }
  if (action.changes.transaction_type && action.changes.transaction_type !== target.type) {
    changes.transactionType = action.changes.transaction_type;
  }
  const nextType = changes.transactionType ?? target.type;
  if (action.changes.category) {
    const category = await resolveCategory(ctx.store, ctx.profile.profileId, action.changes.category, nextType);
    if (!category) return { kind: "text", text: unknownCategoryMessage(nextType) };
    if (category !== target.category) changes.category = category;
  }
  if (Object.keys(changes).length === 0) {
    return { kind: "text", text: "What should I change on that transaction?" };
  }
  // A change to the amount alone names both amounts; nothing changes until Confirm.
  const text = Object.keys(changes).length === 1 && changes.amount
    ? `Change ${target.description} from ${formatMoneyAmount(target.amount, target.currency)} to ${formatMoneyAmount(changes.amount, target.currency)}?`
    : [
      "Update this transaction?",
      oneLine(target),
      describeChanges(target, changes),
    ].join("\n");
  const delivery = await saveConfirmation(ctx, text, {
    type: "correct_transaction",
    originUpdateId: String(ctx.updateId),
    transactionId: target.transactionId,
    changes,
  });
  if (delivery.kind !== "confirm") return delivery;
  return {
    ...delivery,
    context: {
      rangeStart: target.transactionDate,
      rangeEnd: target.transactionDate,
      category: target.category,
      detail: null,
      summaryKind: "correction",
      transactionId: target.transactionId,
      pendingActionId: delivery.actionId,
    },
  };
}

async function deleteTransaction(
  action: Extract<FinanceAction, { type: "delete_transaction" }>,
  ctx: ActionContext,
): Promise<Delivery> {
  const own = await listOwn(ctx);
  // Right after removing an entry, "undo" puts it back rather than removing another.
  if (action.undo_last) {
    const removed = justRemoved(own, ctx.now);
    if (removed) {
      await ctx.store.updateTransaction(ctx.profile.profileId, removed.transactionId, { status: "active" });
      return { kind: "text", text: `Put back ${removed.description} (${formatMoneyAmount(removed.amount, removed.currency)}, ${formatDisplayDate(removed.transactionDate)}).` };
    }
  }
  const matches = findCandidates(own, {
    transactionId: action.transaction_id,
    descriptionQuery: action.description_query,
    undoLast: action.undo_last,
  });
  if (matches.length === 0) return { kind: "text", text: "I couldn't find a transaction to delete." };
  if (matches.length > 1) return { kind: "text", text: describeCandidates(matches) };
  const target = matches[0];
  return saveConfirmation(
    ctx,
    `${removeQuestion(`${target.description} (${formatMoneyAmount(target.amount, target.currency)}, ${formatDisplayDate(target.transactionDate)})`)}\n${REMOVE_NOTE}`,
    {
      type: "delete_transaction",
      originUpdateId: String(ctx.updateId),
      transactionId: target.transactionId,
    },
  );
}

/** Whether a question asks them to pick between things, which Yes or No can't answer. */
export function asksEitherOr(question: string): boolean {
  return /\bor\b(?!\s+not\b)/i.test(question);
}

/** How long after removing an entry "undo" still means put it back. */
const RESTORE_WINDOW_MS = 30 * 60 * 1000;

/** The entry they removed last, when removing it was the newest change in the last half hour. */
export function justRemoved(transactions: TransactionRecord[], now: Date): TransactionRecord | null {
  const removed = transactions
    .filter((item) => item.status === "deleted")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  if (!removed) return null;
  const at = Date.parse(removed.updatedAt);
  if (!Number.isFinite(at) || now.getTime() - at > RESTORE_WINDOW_MS || at > now.getTime() + 60_000) return null;
  const newer = transactions.some((item) => item.status === "active" && (item.createdAt > removed.updatedAt || item.updatedAt > removed.updatedAt));
  return newer ? null : removed;
}

function describeChanges(
  target: TransactionRecord,
  changes: {
    amount?: string;
    category?: string;
    description?: string;
    date?: string;
    transactionType?: "income" | "expense";
  },
): string {
  const lines: string[] = [];
  if (changes.amount) lines.push(`Amount: ${formatMoneyAmount(target.amount, target.currency)} → ${formatMoneyAmount(changes.amount, target.currency)}`);
  if (changes.category) lines.push(`Category: ${target.category} → ${changes.category}`);
  if (changes.description) lines.push(`Description: ${target.description} → ${changes.description}`);
  if (changes.date) lines.push(`Date: ${formatDisplayDate(target.transactionDate)} → ${formatDisplayDate(changes.date)}`);
  if (changes.transactionType) lines.push(`Type: ${target.type} → ${changes.transactionType}`);
  return lines.join("\n");
}

/** "(paid USD 15.00)" for a payment made in another currency, kept in the note when it was converted. */
function paidNote(notes: string): string {
  const paid = /Paid ([A-Z]{3} [\d.]+)/.exec(notes);
  return paid ? ` (paid ${paid[1]})` : "";
}

function confirmCreateText(drafts: TransactionDraft[], big = false, question: string | null = null): string {
  const lines = big ? [BIG_QUESTION] : question ? [] : [drafts.length === 1 ? "Save this?" : `Save these ${drafts.length} transactions?`];
  if (question) lines.unshift(question);
  drafts.forEach((draft, index) => {
    const prefix = drafts.length > 1 ? `${index + 1}. ` : "";
    lines.push(
      // A payment with no name of its own is named after its category: say it once, not "Misc · Misc".
      // Which way the money went comes first, so a slip between money in and money out is seen before the yes.
      [`${prefix}${draft.transactionType === "income" ? "Money in" : isPutAside({ type: draft.transactionType, category: draft.category }) ? "Put aside" : "Spent"}: ${formatMoneyAmount(draft.amount, draft.currency)}${paidNote(draft.notes)}`, draft.category,
        ...(draft.description.trim().toLowerCase() === draft.category.trim().toLowerCase() ? [] : [draft.description]), formatDisplayDate(draft.date)].join(" · "),
    );
  });
  return lines.join("\n");
}

/** Saved payments each draft repeats: same day, type, amount, currency and description. */
export function alreadySaved(drafts: TransactionDraft[], saved: TransactionRecord[]): TransactionRecord[] {
  const same = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();
  const found = new Map<string, TransactionRecord>();
  for (const draft of drafts) {
    const match = saved.find((row) => row.status === "active" && row.type === draft.transactionType && row.transactionDate === draft.date
      && row.currency === draft.currency && toMinor(row.amount) === toMinor(draft.amount)
      && same(row.description, draft.description));
    if (match) found.set(match.transactionId, match);
  }
  return [...found.values()];
}

function confirmRepeatText(drafts: TransactionDraft[], repeats: TransactionRecord[]): string {
  const line = (row: TransactionRecord) => `${formatMoneyAmount(row.amount, row.currency)} · ${row.category} · ${row.description} · ${formatDisplayDate(row.transactionDate)}`;
  if (drafts.length === 1) return [`You already have this saved:`, line(repeats[0]), "", "Save it again?"].join("\n");
  return [`Already saved:`, ...repeats.map((row) => `- ${line(row)}`), "", confirmCreateText(drafts)].join("\n");
}

export async function saveConfirmation(
  ctx: ActionContext,
  text: string,
  payload: PendingPayload,
): Promise<Delivery> {
  const parsed = pendingPayloadSchema.safeParse(payload);
  if (!parsed.success) return { kind: "text", text: "I couldn't prepare that confirmation. Nothing was changed." };
  const userId = ctx.profile.profileId;
  const existing = await ctx.store.listPendingActions(userId);
  const open = existing.find((action) => {
    if (action.status !== "pending" || Date.parse(action.expiresAt) <= ctx.now.getTime()) return false;
    return action.payloadJson.includes(`"originUpdateId":"${payload.originUpdateId}"`);
  });
  const actionId = open?.actionId ?? ctx.createActionId();
  if (!open) {
    await ctx.store.appendPendingAction({
      actionId,
      userId,
      chatId: String(ctx.chatId),
      actionType: payload.type,
      payloadJson: JSON.stringify(parsed.data),
      status: "pending",
      expiresAt: new Date(ctx.now.getTime() + ctx.pendingTtlMs).toISOString(),
      createdAt: ctx.now.toISOString(),
    });
  }
  // The new card takes the place of the older ones in this chat. A retried turn reuses its card and closes them again.
  await closeReplacedCards(ctx.store, userId, String(ctx.chatId));
  return { kind: "confirm", text, actionId };
}

function resolveRange(
  action: {
    period?: RelativePeriod | null;
    month?: number | null;
    year?: number | null;
    start_date?: string | null;
    end_date?: string | null;
  },
  today: string,
) {
  return resolveQueryRange({
    period: action.period,
    month: action.month,
    year: action.year,
    startDate: action.start_date,
    endDate: action.end_date,
    today,
  });
}

async function listOwn(ctx: ActionContext): Promise<TransactionRecord[]> {
  return ctx.store.listTransactions(ctx.profile.profileId);
}
