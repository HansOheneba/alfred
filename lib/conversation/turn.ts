import { dropRepeatedName, dropStockOpener } from "./name-once";
import { amountOverLimit, amountsSaid } from "@/lib/conversation/amounts-said";
import { clientTurnUpdateId, isClientMessageId, isPaymentNoticeIntent, type ChatMessageRecord, type MessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import type { Channel } from "@/lib/ai/persona";
import { asksForConfirm, claimsSaved, intentOf, keepsFacts, nowLine, talksOfSaving, voiceDelivery, type Voice } from "@/lib/ai/voice";
import type { IngestDeps } from "@/lib/bank/ingest";
import {
  applyResolved,
  askAgain,
  askNextReply,
  isLabelUndo,
  groundedPaymentLabel,
  proposableLabel,
  explicitExpenseCategory,
  hedgesPurpose,
  labelShortcut,
  paymentPurposeUnclear,
  paymentPurposeNeedsClassification,
  resolvedFrom,
  UNMATCHED_LABEL,
  waitingPayments,
  type WaitingPayments,
} from "@/lib/bank/reply";
import type { BankMessage, BankStore } from "@/lib/bank/store";
import { disputesPayment, isPaymentSkipRequest, isUnresolvedPaymentNotice, PAYMENT_NOTICE_STAYS_PENDING } from "@/lib/bank/notice-policy";
import { questionFor } from "@/lib/bank/notify";
import { fileAsSaid } from "@/lib/bank/change-reason";
import { asksForAnotherChange, namesMoney, newSpends, repeatsCaptured, type Captured } from "@/lib/conversation/new-spends";
import { openThread } from "@/lib/conversation/thread";
import { welcomeFor } from "@/lib/conversation/welcome";
import { decidePaymentAnswer, nearbyIds, nearbyPayments, openLabelProposal, proposeLabels, type Proposal } from "@/lib/conversation/proposals";
import { asksEitherOr, handleAction, saveConfirmation, shownAs, type ActionContext, type Delivery } from "@/lib/finance/action-router";
import {
  askedGroupId, describeGroup, fileAndAskNext, groundedOutcome, groupLines, groupQuestion, nextGroup, outcomeWords, SKIP_GROUP, SORT_QUESTION, sortIntent,
  type MovementSorter, type SortGroup, type SortOutcome,
} from "@/lib/conversation/sorting";
import { crisisReply, soundsLikeCrisis } from "@/lib/conversation/crisis";
import { asksAboutAccounts, attentionLine, interpretWithContext, type ChatCue } from "@/lib/finance/context";
import { dateOf } from "@/lib/finance/said-day";
import { incomeFor, incomePurpose, simpleIncome, simpleIncomeAction, simpleLog, simpleLogAction, type SimpleIncome, type SimpleLog } from "@/lib/finance/simple-log";
import type { AttentionSummary } from "@/lib/finance/accounting/types";
import type { LoanStore } from "@/lib/finance/loans";
import { answerTypedDecision, decidePending, latestOpenPending, typedDecision, type Settled } from "@/lib/finance/pending";
import { actionsOf, offeredActions, type FinanceAction, type InterpretedAction } from "@/lib/finance/schemas";
import { readReportingTransactions, type FinanceStore } from "@/lib/finance/store";
import type { MilestoneNote } from "@/lib/milestones/progress";
import { nothingReply, saysNothingToday } from "@/lib/reminders/checkin-chat";
import type { ConversationContext } from "@/lib/finance/conversation";
import { createLookup } from "@/lib/conversation/lookups";
import { bankTextsOn } from "@/lib/bank/switch";
import { setupOffer, type SetupGuide } from "@/lib/onboarding/chat-setup";
import { actionStep, stepper } from "@/lib/conversation/steps";
import { rememberedAnswers } from "@/lib/conversation/remembered";
import { remember } from "@/lib/learning/log";
import { logError, logInfo } from "@/lib/log";
import { aboutForPrompt, type NotebookStore } from "@/lib/notebook/store";
import { notesForPrompt, type PeopleStore } from "@/lib/people/store";
import type { InlineButton } from "@/lib/telegram/client";
import { formatMoneyAmount, localGreeting } from "@/lib/telegram/messages";
import { capMinor } from "@/lib/finance/amount-cap";
import { canonicalizeAmount, overLimitReply, toMinor } from "@/lib/finance/money";
import { categoryList, normalizeCategory, readCategories } from "@/lib/finance/categories";
import { isRealDate, zonedYmd } from "@/lib/finance/dates";
import { repairedAmounts } from "@/lib/finance/repaired-amounts";
import { withNumeralAmounts } from "@/lib/finance/word-amounts";
import type { CategoryRecord, PendingActionRecord, TransactionRecord } from "@/lib/finance/types";

export type TurnDeps = {
  store: FinanceStore;
  interpret: (request: InterpretRequest) => Promise<InterpretedAction>;
  createId: () => string;
  messages?: MessageLog | null;
  voice?: Voice | null;
  bank?: BankStore | null;
  loans?: LoanStore | null;
  people?: PeopleStore | null;
  notebook?: NotebookStore | null;
};

export type TurnReply = Delivery & {
  intent?: string; buttons?: InlineButton[][]; paymentNotice?: ChatMessageRecord["paymentNotice"]; newTopic?: boolean;
  setupGuide?: SetupGuide;
  settledActionId?: string;
  milestone?: MilestoneNote;
};

type TurnOptions = { channel: Channel; excludeClientId?: string | null; replyToPayment?: ChatMessageRecord["paymentNotice"] | null; newTopic?: boolean };

export async function converse(text: string, ctx: ActionContext, deps: TurnDeps, options: TurnOptions): Promise<TurnReply> {
  const started = Date.now();
  const seen: TurnSeen = { actions: [], model: null };
  const typed = repairedAmounts(text);
  const read = withNumeralAmounts(typed.text);
  const asSaid = { ...ctx, said: text };
  const said = await converseTurn(read, typed.repaired || read !== typed.text ? { ...asSaid, confirmTransactions: "always" } : asSaid, deps, options, seen);
  const reply = await withoutRepeatedName(said, ctx, deps, options);
  await remember(ctx.learning, (log) => log.trace({
    ownerId: ctx.profile.profileId, channel: options.channel === "telegram" ? "telegram" : "web", actions: seen.actions, model: seen.model,
    latencyMs: Date.now() - started, intent: reply.intent ?? null, proposed: reply.kind === "confirm", refused: /haven't changed this payment|couldn't tell which/i.test(reply.text),
  }));
  return reply;
}

async function withoutRepeatedName(said: TurnReply, ctx: ActionContext, deps: TurnDeps, options: TurnOptions): Promise<TurnReply> {
  const opened = dropStockOpener(said.text);
  const reply = opened === said.text ? said : { ...said, text: opened };
  const name = ctx.profile.preferredName?.trim();
  if (!name || !deps.messages || !reply.text.toLowerCase().includes(name.toLowerCase())) return reply;
  const recent = (await deps.messages.listRecent(ctx.profile.profileId, 8))
    .filter((item) => item.role === "assistant" && (!options.excludeClientId || item.clientId !== options.excludeClientId))
    .slice(-3).map((item) => item.body);
  const text = dropRepeatedName(reply.text, name, recent);
  return text === reply.text ? reply : { ...reply, text };
}

async function answersQuestion(deps: TurnDeps, ctx: ActionContext, options: TurnOptions): Promise<boolean> {
  if (!deps.messages || options.newTopic) return false;
  const recent = await deps.messages.listRecent(ctx.profile.profileId, 4);
  const last = recent.filter((item) => item.clientId !== options.excludeClientId).at(-1);
  return last?.role === "assistant" && !last.intent?.startsWith("checkin:") && /\?\s*$/.test(last.body);
}

type TurnSeen = { actions: string[]; model: string | null };

async function converseTurn(text: string, ctx: ActionContext, deps: TurnDeps, options: TurnOptions, seen: TurnSeen): Promise<TurnReply> {
  const step = stepper(ctx.progress);
  step("Reading your message");
  if (soundsLikeCrisis(text)) return { kind: "text", text: crisisReply(ctx.profile.currency), intent: "chat:crisis" };
  if (ctx.checkIn && saysNothingToday(text) && !(await answersQuestion(deps, ctx, options))) {
    const [transactions, milestone] = await Promise.all([readReportingTransactions(ctx.store, ctx.profile.profileId), ctx.checkIn("nothing").catch(() => null)]);
    const reply = nothingReply({ transactions, userId: ctx.profile.profileId, currency: ctx.profile.currency, today: zonedYmd(ctx.now, ctx.profile.timezone) });
    return { kind: "text", text: reply.text, intent: "checkin:nothing", ...(reply.chart ? { chart: reply.chart } : {}), ...(milestone ? { milestone } : {}) };
  }
  const lastFocus = await paymentNoticeFocus(deps.messages, ctx.profile.profileId, options);
  if (lastFocus && !lastFocus.requiresPurpose && deps.bank) {
    const source = await deps.bank.getMessage(ctx.profile.profileId, lastFocus.bankMessageId);
    const filed = source && await fileAsSaid({ bank: deps.bank, ledger: ctx.store }, ctx.profile.profileId, source, text);
    if (filed) return { kind: "text", text: filed, intent: "bank:label", paymentNotice: lastFocus, ...(await filedCheckIn(ctx)) };
  }
  const noticeFocus = lastFocus && await sentAgain(text, deps, ctx, options, lastFocus) ? undefined : lastFocus;
  const closedNotice = Boolean(noticeFocus && !noticeFocus.requiresPurpose);
  const closedSource = closedNotice && noticeFocus ? await deps.bank?.getMessage(ctx.profile.profileId, noticeFocus.bankMessageId) : null;
  const independentExpenseAllowed = closedSource?.ownerId === ctx.profile.profileId && closedSource.direction === "in" && closedSource.status !== "needs_label";
  const ownedOutgoing = closedSource?.ownerId === ctx.profile.profileId && closedSource.direction === "out" && closedSource.status !== "needs_label" ? closedSource : null;
  const confirmation = await confirmationAfterBoundary(deps, ctx, options);
  const currentMessageId = noticeFocus === undefined ? undefined : noticeFocus?.requiresPurpose ? noticeFocus.bankMessageId : null;
  const ordinaryReply = (reply: TurnReply): TurnReply => closedNotice || confirmation.fenced || options.newTopic ? { ...reply, newTopic: true } : reply;
  const keepNoticeFocus = async (reply: TurnReply, retainClosed = false): Promise<TurnReply> => {
    if (!noticeFocus || !noticeFocus.requiresPurpose && !retainClosed) return ordinaryReply(reply);
    const message = noticeFocus.requiresPurpose ? await deps.bank?.getMessage(ctx.profile.profileId, noticeFocus.bankMessageId) : null;
    return { ...reply, paymentNotice: { ...noticeFocus, requiresPurpose: Boolean(message?.ownerId === ctx.profile.profileId && message.status === "needs_label") } };
  };
  const decision = typedDecision(text);
  const settled = noticeFocus === undefined && !options.newTopic
    ? confirmation.onlyShown
      ? decision && confirmation.pending ? await decidePending({ decision, actionId: confirmation.pending.actionId, chatId: String(ctx.chatId) }, ctx) : null
      : await answerTypedDecision(text, ctx)
    : null;
  if (settled) return ordinaryReply({ ...settledReply(settled), ...(confirmation.onlyShown && confirmation.pending ? { settledActionId: confirmation.pending.actionId } : {}) });
  if (noticeFocus?.requiresPurpose && decision && !options.newTopic) {
    const proposal = await openLabelProposal(ctx, noticeFocus.bankMessageId);
    if (proposal) {
      const decided = await decidePending({ decision, actionId: proposal.actionId, chatId: null }, ctx);
      return keepNoticeFocus({ kind: "text", text: decided.text, intent: "bank:label", ...(decided.milestone ? { milestone: decided.milestone } : {}) });
    }
  }

  const ingest: IngestDeps | null = deps.bank
    ? { bank: deps.bank, ledger: ctx.store, now: ctx.now, createId: deps.createId, loans: deps.loans ?? undefined, people: deps.people, ...(ctx.rememberPayee !== undefined ? { remember: ctx.rememberPayee } : {}) }
    : null;
  if (!options.newTopic && noticeFocus && ingest && isPaymentSkipRequest(text)) {
    const source = await ingest.bank.getMessage(ctx.profile.profileId, noticeFocus.bankMessageId);
    if (source?.ownerId === ctx.profile.profileId && isUnresolvedPaymentNotice(source)) {
      const question = await questionFor(ingest.loans, ctx.profile, source, ingest.people, ingest.bank);
      return { kind: "text", text: PAYMENT_NOTICE_STAYS_PENDING, intent: "bank:label",
        buttons: question.buttons, paymentNotice: { bankMessageId: source.id, requiresPurpose: true } };
    }
  }
  const categories = await readCategories(ctx.store, ctx.profile.profileId);
  const separateExpense = noticeFocus && !noticeFocus.requiresPurpose && independentExpenseAllowed ? independentExpenseRequest(text, ctx.profile.currency, categories) : null;
  if (separateExpense) {
    return ordinaryReply({ ...(await handleAction(separateExpense, ctx)), intent: "create_transaction" });
  }
  if (noticeFocus && !options.newTopic && disputesPayment(text)) {
    const source = await deps.bank?.getMessage(ctx.profile.profileId, noticeFocus.bankMessageId);
    const entry = source?.ownerId === ctx.profile.profileId && source.transactionId
      ? (await ctx.store.listTransactions(ctx.profile.profileId)).find((item) => item.transactionId === source.transactionId && item.status === "active")
      : null;
    if (entry) return ordinaryReply({ ...(await handleAction({ type: "delete_transaction", transaction_id: entry.transactionId, description_query: null, undo_last: false }, ctx)), intent: "delete_transaction" });
    if (source?.ownerId === ctx.profile.profileId && !isUnresolvedPaymentNotice(source)) {
      const nothing = source.kind === "transfer_own"
        ? "That one was only your own money moving, so it isn't in your spending or income. There's nothing to remove."
        : "Nothing from that alert is in your spending or income, so there's nothing to remove.";
      return keepNoticeFocus({ kind: "text", text: nothing, intent: "chat:other" }, true);
    }
  }
  if (noticeFocus !== undefined && isLabelUndo(text)) {
    return keepNoticeFocus({ kind: "text", text: "I haven't undone anything. Tell me which payment to change, or open Review.", intent: "chat:other" }, true);
  }
  const shortcut = ingest && !options.newTopic ? await labelShortcut(ingest, ctx.profile, text) : null;
  if (shortcut) return ordinaryReply({ kind: "text", text: shortcut.text, intent: "bank:label", buttons: shortcut.buttons });

  if (localGreeting(text) && deps.messages && (await deps.messages.listRecent(ctx.profile.profileId, 2)).filter((item) => item.clientId !== options.excludeClientId).length === 0) {
    return { kind: "text", text: await welcomeFor(ctx.profile, deps.bank), intent: "welcome" };
  }

  const [waiting, pending, people, about] = await Promise.all([
    ingest && !options.newTopic ? waitingPayments(ingest, ctx.profile, { currentMessageId }) : Promise.resolve(null),
    noticeFocus === undefined && !options.newTopic ? confirmation.onlyShown ? Promise.resolve(confirmation.pending) : latestOpenPending(ctx.store, ctx.profile.profileId, ctx.now) : Promise.resolve(null),
    notesForPrompt(deps.people, ctx.profile.profileId),
    aboutForPrompt(deps.notebook, ctx.profile.profileId),
  ]);
  const sort = noticeFocus === undefined && !options.newTopic ? await openSortGroups(ctx.sorting, deps.messages, ctx.profile.profileId, options.excludeClientId) : null;
  if (sort && SKIP_GROUP.test(text.trim())) return ordinaryReply(await askSortGroup(ctx, sort, true));
  const moneyIn = noticeFocus === undefined && !waiting?.current && !sort ? await incomeTurn(text, ctx, deps, options, categories) : null;
  if (moneyIn) return ordinaryReply(moneyIn);
  const acknowledgement = !waiting?.current ? closedNoticeAcknowledgement(text) : null;
  if (noticeFocus !== undefined && acknowledgement) {
    return keepNoticeFocus({ kind: "text", text: acknowledgement, intent: "chat:other" }, true);
  }
  const asksSomethingElse = text.includes("?") && (text.trim().match(/\S+/g) ?? []).length >= 3;
  const namesAnotherAmount = !hedgesPurpose(text) && namesMoney(text, zonedYmd(ctx.now, ctx.profile.timezone), waiting?.current?.amount);
  if (noticeFocus !== undefined && !asksSomethingElse && !namesAnotherAmount && paymentPurposeUnclear(text, waiting?.current?.direction ?? "in", categories)) {
    if (ingest && waiting?.current) {
      const again = await askAgain(ingest, ctx.profile, waiting.current, purposeQuestionIntro(waiting.current, "I'll leave this uncategorised until you tell me what it was for."));
      return keepNoticeFocus({ kind: "text", text: again.text, intent: "bank:label", buttons: again.buttons });
    }
    return keepNoticeFocus({ kind: "text", text: "That notice has no open purpose question. Tell me which payment you mean if you'd like to label one.", intent: "chat:other" }, true);
  }
  let open: string[] = [];
  const askedAbout = waiting?.current && (waiting.exactQuestion || (noticeFocus === undefined && await alfredAskedAboutPayment(deps.messages, ctx.profile.profileId, options.excludeClientId))) ? waiting.current : null;
  const proposal = askedAbout ? await openProposalText(deps.messages, ctx, askedAbout.id, options.excludeClientId) : null;
  const remembered = askedAbout && deps.bank ? await rememberedAnswers({ bank: deps.bank, store: ctx.store, loans: deps.loans }, ctx.profile, askedAbout) : [];
  const earlier = noticeFocus?.requiresPurpose ? await saidAboutPayment(deps.messages, ctx.profile.profileId, noticeFocus.bankMessageId, options.excludeClientId) : [];
  const lookup = createLookup({ store: ctx.store, bank: deps.bank, loans: deps.loans, notebook: deps.notebook, people: deps.people }, ctx.profile);
  const request = (said: string): Parameters<typeof interpretWithContext>[0] => ({
    services: [ctx.bills && "bills", ctx.accountManagement && "accounts", ctx.preferences && "settings"].filter((value): value is string => Boolean(value)),
    text: said,
    picture: ctx.picture ?? null,
    lookup,
    profile: ctx.profile,
    store: ctx.store,
    now: ctx.now,
    interpret: deps.interpret,
    messages: options.newTopic ? null : deps.messages,
    excludeClientId: options.excludeClientId,
    channel: options.channel,
    waiting: waiting ? { lines: waiting.lines, current: waiting.currentNumber } : null,
    plainLogs: noticeFocus === undefined,
    people,
    about,
    strong: Boolean(waiting || sort || actionsMayNeedCare(text)),
    progress: step,
    open: (history) => {
      open = openThread({ history: noticeFocus === undefined ? history : [], waiting, pending, now: ctx.now });
      if (sort) open.push(sortGuidance(sort));
      if (noticeFocus !== undefined || askedAbout) {
        const nearby = waiting?.current ? nearbyPayments(waiting.current, waiting.listed, ctx.profile) : [];
        open.push(waiting?.currentNumber
          ? [
              `Alfred just asked what waiting payment ${waiting.currentNumber} was for. Answer it with label_payments. A short reply like "malt", "fuel" or "Claude" names what it was for: use the category it implies, with their word as the description.`,
              nearby.length ? `Other waiting payments around the same time: ${nearby.join("; ")}. If what the person says also explains one of these (a card top-up and the charge right after it, say), label it in the same answer.` : "",
              "Alfred shows the person its reading and asks before saving, so choose the label that matches what they mean in their own words: money out that someone will pay back is lent to that person, money moved onto their own card or account is own_transfer.",
              "lent only fits money OUT. When someone owes them for something paid from the card or account this money went onto, put lent on that later OUT payment, and keep this payment as own_transfer.",
              "A spending category never fits money IN. When money came onto their card or account to pay for something (\"that's what I used to pay for Claude\"), this payment is own_transfer and the category goes on the OUT payment it paid for, usually the one right after it.",
              remembered.length ? `How they filed payments like this one before: ${remembered.join("; ")}. If this one looks the same, or they say it's the same, propose the same reading; their own words always win.` : "",
              earlier.length ? `Earlier about this payment they said: ${earlier.map((item) => `"${item}"`).join(", then ")}. Read the new message together with that.` : "",
              proposal ? `Alfred already showed this reading, still waiting for a yes: "${proposal.replace(/\s+/g, " ").slice(0, 400)}". If the new message corrects or adds to it, answer with the full corrected set of labels.` : "",
              "If they ask what you need, or say yes to a reading from earlier in the conversation, answer with label_payments for that reading now: Alfred shows it with Yes and No. Never offer in chat to save something.",
              "If the purpose is unclear, ask; never invent a person or purpose they didn't give, or log the same payment again.",
              "If the message is about something else, like a question about their money or a different payment to log, answer that instead and leave this payment waiting.",
            ].filter(Boolean).join(" ")
          : "The last private payment notice did not leave an open purpose question. A bare reply does not answer an older payment question or confirmation. A payment they describe with its own amount is a new one: log it with create_transaction. Ask which payment they mean if needed.");
      }
      return open;
    },
  });
  let { action, context, cue, unread, lookedUp, found } = await interpretWithContext(request(text));
  let read = text;
  if (!pending && noticeFocus === undefined && isConfirmation(action)) {
    const asked = await alfredsOpenQuestion(deps.messages, ctx.profile.profileId, options.excludeClientId);
    if (asked) {
      read = `Yes, go ahead with what you asked: "${asked}"${text.trim().length > 12 ? ` (${text.trim()})` : ""}`;
      ({ action, context, cue, unread, lookedUp, found } = await interpretWithContext(request(read)));
      if (isConfirmation(action)) ({ action, context, cue, unread, lookedUp, found } = await interpretWithContext(request(`${read}\n\n(${NO_CARD_NOTE})`)));
    } else if (amountsSaid(text).size > 0) {
      ({ action, context, cue, unread, lookedUp, found } = await interpretWithContext(request(`${read}\n\n(${NEW_REQUEST_NOTE})`)));
    }
  }
  const tooBig = noticeFocus === undefined && !waiting?.current && (unread === "invalid" || actionsOf(action).every((item) => item.type === "chat" || item.type === "clarify" || item.type === "answer_confirmation"))
    ? amountOverLimit(read, capMinor(ctx.profile.currency)) : null;
  if (tooBig !== null) {
    logInfo("amount_over_limit", { userId: ctx.profile.profileId });
    return ordinaryReply({ kind: "text", text: overLimitReply(ctx.profile.currency, /\bbudget/i.test(text)), intent: "chat:over_limit" });
  }
  const named = noticeFocus === undefined && !waiting?.current ? simpleLog(text, ctx.profile.currency, categories) : null;
  if (named?.named) action = withoutUndo(action);
  const asSpend = (anyItem: boolean): boolean => {
    if (noticeFocus !== undefined || waiting?.current) return false;
    if (!onlyWords(action) && !(named?.named && !actionsOf(action).some((item) => item.type === "create_transaction"))) return false;
    const log = simpleLog(text, ctx.profile.currency, categories);
    const logged = log && (log.category || anyItem || log.named && !onlyWords(action)) ? simpleLogAction(log, log.category ?? "Misc", zonedYmd(ctx.now, ctx.profile.timezone)) : null;
    if (!log || !logged) return false;
    logInfo("chat_was_a_spend", { userId: ctx.profile.profileId });
    action = logged;
    unread = undefined;
    return true;
  };
  asSpend(false);
  const saved = savedRowCheck(read, await ctx.store.listTransactions(ctx.profile.profileId));
  const slip = unread ? null : chatSlip(action, slipSource(read, cue, found, [...open, ...(waiting?.lines ?? [])], ctx.profile.timezone), saved);
  if (slip) {
    logInfo("chat_slip", { userId: ctx.profile.profileId, slip });
    const again = await interpretWithContext(request(`${read}\n\n(${SLIP_NOTES[slip]})`));
    if (!again.unread) ({ action, context, cue, unread, lookedUp, found } = again);
    const still = chatSlip(action, slipSource(read, cue, found, [...open, ...(waiting?.lines ?? [])], ctx.profile.timezone), saved);
    if (still && !(still === "figure" && lookedUp)) action = plainChat(action, still);
  }
  asSpend(true);
  if (named?.named) action = withFullName(action, named, zonedYmd(ctx.now, ctx.profile.timezone));
  seen.actions = [...(found ?? []).map(lookupTrace), ...actionsOf(action).map((item) => item.type)];
  seen.model = waiting || sort || actionsMayNeedCare(text) ? "strong" : "default";
  logInfo("interpreted", { userId: ctx.profile.profileId, action: action.type === "several" ? action.actions.map((item) => item.type).join("+") : action.type });

  if (unread && ingest && waiting?.current) {
    const intro = unread === "outage" ? OUTAGE_INTRO : unread === "account" ? ACCOUNT_OUTAGE_INTRO : undefined;
    const again = await askAgain(ingest, ctx.profile, waiting.current, noticeFocus !== undefined ? purposeQuestionIntro(waiting.current, intro ?? "I couldn't understand that answer.") : intro);
    return keepNoticeFocus({ kind: "text", text: again.text, intent: "bank:label", buttons: again.buttons });
  }

  const spends = noticeFocus !== undefined && !options.newTopic
    ? newSpends({ actions: actionsOf(action), text, today: zonedYmd(ctx.now, ctx.profile.timezone), currency: ctx.profile.currency, categories }) : null;
  const actions = actionsOf(action);
  const mutations = actions.filter((item) => NOTICE_FINANCIAL_MUTATIONS.has(item.type) || closedNotice && item.type === "label_payments");
  const independent = closedNotice ? await Promise.all(mutations.map(async (item) => {
    if (ownedOutgoing && item.type === "create_transaction" && item.transactions[0]?.transaction_type === "income") return groundedIndependentIncome(item, text, ctx);
    if (!groundedIndependentMutation(item, text, ctx, categories)) return false;
    return item.type !== "create_transaction" || independentExpenseAllowed || Boolean(ownedOutgoing && await separateOutgoingExpense(item, ownedOutgoing, text, ctx));
  })) : [];
  const allowedIndependent = closedNotice && actions.length === 1 && mutations.length === 1 && independent.every(Boolean);
  const current = waiting?.current;
  const source = noticeFocus?.requiresPurpose ? current : ownedOutgoing;
  const captured = source && mutations.some((item) => item.type === "create_transaction") ? await capturedPayment(source, ctx) : null;
  const repeated = Boolean(spends && captured && repeatsCaptured(spends, captured));
  if (spends && !repeated && (noticeFocus?.requiresPurpose ? current : independentExpenseAllowed || ownedOutgoing)) {
    return { ...(await handleAction(spends.log, ctx)), intent: "create_transaction", newTopic: true };
  }
  const separateLog = Boolean(noticeFocus?.requiresPurpose && captured && actions.length === 1 && mutations.length === 1 && mutations[0].type === "create_transaction"
    && groundedIndependentMutation(mutations[0], text, ctx, categories) && mutations[0].transactions.every((item) => !captured.amounts.has(toMinor(item.amount))));
  const anotherChange = closedNotice && asksForAnotherChange(actions, text);
  if (noticeFocus !== undefined && mutations.length > 0 && (repeated || !allowedIndependent && !separateLog && !anotherChange)) {
    if (ingest && waiting?.current) {
      const again = await askAgain(ingest, ctx.profile, waiting.current, purposeQuestionIntro(waiting.current, "I couldn't safely match that answer to the captured payment. Tell me its purpose again or choose below."));
      return keepNoticeFocus({ kind: "text", text: again.text, intent: "bank:label", buttons: again.buttons });
    }
    return keepNoticeFocus({ kind: "text", text: notSureWhichPayment(closedSource?.ownerId === ctx.profile.profileId ? closedSource : null, repeated), intent: WHICH_PAYMENT }, true);
  }
  if (actions.some(item => SERVICE_MANAGEMENT_WRITES.has(item.type)) && actions.filter(item => NOTICE_FINANCIAL_MUTATIONS.has(item.type) || item.type === "label_payments"
    || item.type === "remember_person" || item.type === "forget_person" || item.type === "remember_about_me"
    || item.type === "clarify" && offeredActions(item.offer).length > 0).length > 1) {
    return keepNoticeFocus({ kind: "text", text: "Let's review one change at a time. Which change should I prepare first? Nothing was changed.", intent: "clarify" });
  }
  const focused = askedAbout;
  if (ingest && focused && actions.some((item) => item.type === "label_payments")) {
    const proposals = actions.flatMap((item) => item.type === "label_payments" ? resolvedFrom(item.answers, waiting!.listed) : [])
      .flatMap((answer) => answer.messageIds.map((id) => ({ message: waiting!.listed.find((message) => message.id === id), label: answer.label })))
      .filter((item): item is Proposal => Boolean(item.message));
    const said = [text, ...(people ?? []), ...remembered, ...(await recentlySaid(deps.messages, ctx.profile.profileId, options.excludeClientId))];
    const fits = (item: Proposal) => groundedPaymentLabel(text, item.message, item.label, categories) || proposableLabel(text, item.message, item.label, said, categories);
    const cleaned = proposals.map((item) => fits(item) ? item : fits({ ...item, label: withoutDetails(item.label) }) ? { ...item, label: withoutDetails(item.label) } : item);
    const decision = decidePaymentAnswer({
      text, asked: focused, proposals: cleaned, nearby: nearbyIds(focused, waiting!.listed),
      categories,
      grounded: (words, message, label) => groundedPaymentLabel(words, message, label, categories), proposable: (words, message, label) => proposableLabel(words, message, label, said, categories),
    });
    const nearby = nearbyIds(focused, waiting!.listed);
    const trimmed = decision.kind === "file" && cleaned.some((item, index) => item !== proposals[index])
      ? cleaned.filter((item) => item.message.id === focused.id || nearby.has(item.message.id)) : null;
    const proposed = decision.kind === "propose" ? await proposeLabels(ctx, decision.items, ctx.profile, text)
      : trimmed?.length ? await proposeLabels(ctx, trimmed, ctx.profile, text) : null;
    if (proposed) return keepNoticeFocus({ ...proposed, intent: "bank:label" });
    if (decision.kind !== "file") {
      const again = await askAgain(ingest, ctx.profile, focused);
      const purpose = text.replace(/\s+/g, " ").trim().slice(0, 180);
      return keepNoticeFocus({ kind: "text", text: purposeQuestionIntro(focused, `I haven't changed this payment. You said “${purpose}”, and I couldn't turn that into a label I'm sure of. Was it a gift, a repayment, your own money, or another type? Choose below, or tell me in other words.`), intent: "bank:label", buttons: again.buttons });
    }
  }
  const purposeDetail = focused ? await earlierFocusedPurpose(deps.messages, ctx.profile.profileId, focused, text, options.excludeClientId, categories) : null;
  const parts: TurnReply[] = [];
  for (const item of actions) {
    parts.push(await perform(item, { text, ctx, deps, ingest, waiting, pending: pending?.actionId ?? null, context, cue, open, channel: options.channel, purposeDetail, lookedUp, found, sort, unread }));
  }
  return keepNoticeFocus(onlyTrueSaves(combine(parts, action), actions, ctx.profile.profileId, saved));
}

const INCOME_ASK = "income:ask";

async function incomeTurn(text: string, ctx: ActionContext, deps: TurnDeps, options: TurnOptions, categories: readonly CategoryRecord[]): Promise<TurnReply | null> {
  const income = simpleIncome(text, ctx.profile.currency, categories);
  if (income && !income.named) {
    return { kind: "text", text: `What was the ${formatMoneyAmount(income.amount, income.currency)} for?`, intent: INCOME_ASK };
  }
  if (income) return incomeCard(income, ctx);
  if (!deps.messages || options.newTopic || typedDecision(text)) return null;
  const recent = (await deps.messages.listRecent(ctx.profile.profileId, 6)).filter((item) => !options.excludeClientId || item.clientId !== options.excludeClientId);
  const asked = recent.at(-1);
  const before = recent.at(-2);
  if (asked?.role !== "assistant" || asked.intent !== INCOME_ASK || before?.role !== "user") return null;
  const purpose = incomePurpose(text);
  const earlier = purpose ? simpleIncome(before.body, ctx.profile.currency, categories) : null;
  return earlier && purpose ? incomeCard({ ...earlier, ...incomeFor(purpose, categories) }, ctx) : null;
}

async function incomeCard(income: SimpleIncome, ctx: ActionContext): Promise<TurnReply | null> {
  const action = simpleIncomeAction(income);
  return action ? { ...(await handleAction(action, ctx)), intent: "create_transaction" } : null;
}

export const UNCONFIRMED_SAVE = "I didn't save that: nothing was written to your records. Send it again and I'll try once more.";

export function onlyTrueSaves(reply: TurnReply, actions: FinanceAction[], userId: string, saved: SavedRowCheck = () => false): TurnReply {
  if (reply.kind !== "text" || reply.receipts?.length || !claimsSaved(reply.text) || saved(reply.text)) return reply;
  if (!actions.length || !actions.every((item) => item.type === "chat" || item.type === "clarify" || item.type === "create_transaction")) return reply;
  logError("false_save_claim", new Error(`A ${actions.map((item) => item.type).join("+")} reply said it saved, but no row was written.`));
  logInfo("false_save_claim", { userId });
  return { ...reply, text: UNCONFIRMED_SAVE };
}

export { overLimitReply };

type Slip = "save" | "figure";

const SLIP_NOTES: Record<Slip, string> = {
  save: "Note from the app, not the person, who never saw your last reply: it said a payment was or will be recorded, or asked whether to record it or to confirm it, but a chat reply or a question saves nothing and has no Yes/No buttons. Never write \"Confirm or cancel\" yourself: the app adds the buttons to its own cards. If this message tells you about money spent or received, answer with create_transaction; when you'd check first, set explicit to false and the app shows a Yes/No card. Otherwise answer without saying anything was or will be recorded.",
  figure: "Note from the app, not the person, who never saw your last reply: it used a figure that isn't in the records you were shown. For how much was spent (a day, week, month or category) or the biggest expense, use get_spending_summary; for money in, get_income_summary. Never add figures up yourself.",
};

const NEW_REQUEST_NOTE = "Note from the app, not the person: no Yes/No card is waiting and Alfred asked nothing, so answer_confirmation does nothing here. This message is a new request in its own right: answer it with the action that does it, like create_transaction, or ask in chat what they meant.";

const NO_CARD_NOTE = "Note from the app, not the person: no Yes/No card is waiting, so answer_confirmation does nothing here. Do what Alfred offered with the action that does it, like create_transaction, or answer in chat.";

const PLAIN_CHAT: Record<Slip, string> = {
  save: "Nothing was saved from that. Tell me the amount and what it was for.",
  figure: "I'd rather not guess at that figure. Ask me how much you spent today, this week or this month and I'll work it out from your records.",
};

function slipSource(read: string, cue: ChatCue, found: { lines: string[] }[] | undefined, open: string[], timeZone: string): string {
  return [
    read, [...amountsSaid(read)].join(" "), cue.snapshot, ...cue.history.map((item) => item.body),
    ...(found ?? []).flatMap((item) => item.lines), ...open, cue.attention ? attentionLine(cue.attention) : "", nowLine(timeZone),
  ].join("\n");
}

export function chatSlip(action: InterpretedAction, source: string, saved: SavedRowCheck = () => false): Slip | null {
  const chats = actionsOf(action).flatMap((item) => (item.type === "chat" && !saved(item.message) ? [item.message] : []));
  const questions = actionsOf(action).flatMap((item) => (item.type === "clarify" && offeredActions(item.offer).length === 0 ? [item.question] : []));
  if (chats.some(talksOfSaving) || [...chats, ...questions].some(asksForConfirm) || questions.some((question) => talksOfSaving(question) && !asksEitherOr(question))) return "save";
  if (chats.some((message) => !keepsFacts(moneyFigures(message).join(" "), source))) return "figure";
  return null;
}

const MONEY = /(?:GH₵|GHS|US\$|USD|EUR|GBP|NGN|KES|[₵$€£₦])\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:cedis?|dollars?|euros?|pounds?|naira)\b/gi;

function moneyFigures(text: string): string[] {
  return text.match(MONEY) ?? [];
}

type SavedRowCheck = (message: string) => boolean;

const OFFER = /\?|\b(?:will|i'll|i will|shall|going to|let me|want me to|should i|can i)\b/i;
const ASKING = /\?\s*$|^\s*(?:is|was|are|were|did|has|have|does|do|can you)\b|\b(?:don['’]?t|can['’]?t|cannot|do not)\s*see\b/i;

function savedRowCheck(read: string, rows: TransactionRecord[]): SavedRowCheck {
  const kept = new Set(rows.filter((row) => row.status === "active").map((row) => toMinor(row.amount)));
  const told = ASKING.test(read) ? new Set<number>() : new Set([...amountsSaid(read)].map((amount) => toMinor(amount)));
  return (message) => {
    if (OFFER.test(message)) return false;
    const amounts = moneyFigures(message).map((figure) => toMinor(figure.replace(/[^\d.]/g, "")));
    return amounts.length > 0 && amounts.every((minor) => kept.has(minor) && !told.has(minor));
  };
}

function withoutUndo(action: InterpretedAction): InterpretedAction {
  const kept = actionsOf(action).filter((item) => item.type !== "delete_transaction" && item.type !== "correct_transaction");
  if (kept.length === actionsOf(action).length) return action;
  return kept.length > 1 ? { type: "several", actions: kept } : kept[0] ?? { type: "chat", message: "", topic: "money" };
}

function withFullName(action: InterpretedAction, log: SimpleLog, today: string): InterpretedAction {
  if (action.type !== "create_transaction" || action.transactions.length !== 1) return action;
  const [draft] = action.transactions;
  if (draft.transaction_type !== "expense" || canonicalizeAmount(draft.amount) !== log.amount) return action;
  return { ...action, transactions: [{ ...draft, description: log.item, date: log.day ? dateOf(log.day, today) : draft.date }] };
}

function onlyWords(action: InterpretedAction): boolean {
  return actionsOf(action).every((item) => item.type === "chat" || (item.type === "clarify" && offeredActions(item.offer).length === 0));
}

function plainChat(action: InterpretedAction, slip: Slip): InterpretedAction {
  const plain = (item: FinanceAction): FinanceAction => (item.type === "chat" ? { ...item, message: PLAIN_CHAT[slip] }
    : item.type === "clarify" && slip === "save" && offeredActions(item.offer).length === 0 ? { type: "chat", message: PLAIN_CHAT[slip], topic: "money" } : item);
  return action.type === "several" ? { ...action, actions: action.actions.map(plain) } : plain(action as FinanceAction);
}

async function confirmationAfterBoundary(deps: TurnDeps, ctx: ActionContext, options: TurnOptions): Promise<{ fenced: boolean; onlyShown: boolean; pending: PendingActionRecord | null }> {
  if (options.channel !== "web" || !deps.messages) return { fenced: false, onlyShown: false, pending: null };
  const history = (await deps.messages.listRecent(ctx.profile.profileId, 64)).filter(item => !options.excludeClientId || item.clientId !== options.excludeClientId);
  const fenced = history.some(item => item.paymentNotice || item.newTopic);
  if (options.newTopic) return { fenced, onlyShown: true, pending: null };
  const last = history.at(-1);
  if (last?.role !== "assistant" || last.paymentNotice) return { fenced, onlyShown: true, pending: null };
  if (!last.clientId || !isClientMessageId(last.clientId)) return { fenced, onlyShown: fenced, pending: null };
  const origin = String(clientTurnUpdateId(last.clientId));
  const intents = (last.intent ?? "").split("+");
  const matching = (await ctx.store.listPendingActions(ctx.profile.profileId)).filter(pending => {
    if (pending.userId !== ctx.profile.profileId || pending.chatId !== String(ctx.chatId) || pending.status !== "pending" || pending.actionType === "account_rule_command" || Date.parse(pending.expiresAt) <= ctx.now.getTime() || !(intents.includes(pending.actionType) || pending.actionType === "label_payments" || pending.actionType === "offer" || pending.actionType === "before_log")) return false;
    try {
      const payload = JSON.parse(pending.payloadJson) as { type?: unknown; originUpdateId?: unknown };
      return payload.type === pending.actionType && payload.originUpdateId === origin;
    } catch { return false; }
  });
  return { fenced, onlyShown: true, pending: matching.length === 1 ? matching[0] : null };
}

const WHICH_PAYMENT = "chat:which-payment";

async function sentAgain(text: string, deps: TurnDeps, ctx: ActionContext, options: TurnOptions, focus: NonNullable<ChatMessageRecord["paymentNotice"]>): Promise<boolean> {
  const [before, last] = ((await deps.messages?.listRecent(ctx.profile.profileId, 4)) ?? []).filter((item) => !options.excludeClientId || item.clientId !== options.excludeClientId).slice(-2);
  return last?.intent === WHICH_PAYMENT && last.paymentNotice?.bankMessageId === focus.bankMessageId
    && (before.body.trim() === text.trim() || namesMoney(text, zonedYmd(ctx.now, ctx.profile.timezone)));
}

function notSureWhichPayment(source: BankMessage | null, repeated: boolean): string {
  const payment = source ? `the ${formatMoneyAmount(source.amount, source.currency)} payment I just logged from your text` : "the payment that just came in";
  return repeated
    ? `Nothing was changed, because that looks like ${payment}. If it's another one, send it again and I'll log it.`
    : `Nothing was changed. I couldn't tell if that's about ${payment}. If it's something new, send it again and I'll take it on its own.`;
}

async function capturedPayment(source: BankMessage, ctx: ActionContext): Promise<Captured> {
  const amount = toMinor(source.amount), fee = toMinor(source.fee);
  const amounts = [amount, amount + fee, amount - fee, fee];
  const dates = new Set([zonedYmd(new Date(source.occurredAt), ctx.profile.timezone)]);
  const linked = (await ctx.store.listTransactions(ctx.profile.profileId)).filter((row) => row.status === "active" && [source.transactionId, source.feeTransactionId].includes(row.transactionId));
  for (const row of linked) {
    const own = toMinor(row.amount);
    amounts.push(own, amount + own, Math.abs(amount - own), ...linked.filter((other) => other !== row).map((other) => own + toMinor(other.amount)));
    dates.add(row.transactionDate);
  }
  return { amounts: new Set(amounts.filter((value) => value > 0)), dates: source.status === "needs_label" ? null : dates, currency: source.currency };
}

async function separateOutgoingExpense(action: Extract<FinanceAction, { type: "create_transaction" }>, source: BankMessage, text: string, ctx: ActionContext): Promise<boolean> {
  const draft = action.transactions[0];
  if (action.transactions.length !== 1 || draft.transaction_type !== "expense") return false;
  const explicitDates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  const explicitDate = explicitDates[0];
  if (explicitDates.length > 1 || explicitDate && (!isRealDate(explicitDate) || draft.date !== explicitDate)) return false;
  const prose = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, "");
  if (/[\p{Pd}\u2212+]\s*(?:(?:[a-z]{3}|GH₵|₵)\s*)?\d/iu.test(prose) || /\b(?:yesterday|tomorrow|last|next|ago)\b/i.test(prose)
    || (prose.match(/\d[\d,]*(?:\.\d{1,2})?/g) ?? []).length !== 1) return false;
  const sourceAmount = toMinor(source.amount), fee = toMinor(source.fee);
  let principalAmount = sourceAmount;
  const amounts = new Set([sourceAmount, sourceAmount + fee, sourceAmount - fee, fee].filter(value => value > 0));
  const dates = new Set([zonedYmd(new Date(source.occurredAt), ctx.profile.timezone)]);
  if (source.transactionId) {
    const rows = await ctx.store.findTransactionsBySource(ctx.profile.profileId, `bank:${source.id}`);
    const principal = rows.find(row => row.userId === ctx.profile.profileId && row.transactionId === source.transactionId && row.status === "active");
    if (!principal || principal.type !== "expense" || principal.currency !== source.currency || toMinor(principal.amount) <= 0) return false;
    const amount = toMinor(principal.amount);
    principalAmount = amount;
    amounts.add(amount); amounts.add(amount + fee);
    if (sourceAmount > amount) amounts.add(sourceAmount - amount);
    dates.add(principal.transactionDate);
  }
  if (source.feeTransactionId) {
    const rows = await ctx.store.findTransactionsBySource(ctx.profile.profileId, `bank:${source.id}:fee`);
    const linkedFee = rows.find(row => row.userId === ctx.profile.profileId && row.transactionId === source.feeTransactionId && row.status === "active");
    if (!linkedFee || linkedFee.type !== "expense" || linkedFee.currency !== source.currency || toMinor(linkedFee.amount) <= 0) return false;
    const amount = toMinor(linkedFee.amount); amounts.add(amount); amounts.add(sourceAmount + amount); amounts.add(principalAmount + amount); dates.add(linkedFee.transactionDate);
  }
  if (draft.currency !== source.currency) return new RegExp(`\\b${draft.currency}(?=\\b|\\d)`, "i").test(text) || draft.currency === "GHS" && /GH₵|₵/.test(text);
  if (!amounts.has(toMinor(draft.amount))) return true;
  return Boolean(explicitDate && draft.date === explicitDate && !dates.has(explicitDate));
}

function groundedIndependentIncome(action: Extract<FinanceAction, { type: "create_transaction" }>, text: string, ctx: ActionContext): boolean {
  const instruction = /^(?:please\s+)?(?:record|log|add)\s+/i.test(text.trim());
  const received = /^(?:i\s+)?(?:received|earned|got|made)\s+/i.test(text.trim());
  const namedIncome = /^(?:salary|paycheck|wages?|gift|income|business\s+income|other\s+income|freelance\s+income)(?=\s|\d)/i.test(text.trim());
  if (action.transactions.length !== 1 || !(instruction || received || namedIncome)
    || instruction && !/\b(?:income|salary|paycheck|wages?|gift)(?=\s|\d|$)/i.test(text)
    || /[?\n;]|\b(?:and|or|then|also|but|maybe|perhaps|probably|think|guess|not|never|loan|lent|borrow\w*|owe|owed|owing|debt|repay\w*|repaid|refund|reimbursement|return\w*|transfer|deposit|own money|my own|on behalf|pay back|to|expense|spent|paid|yesterday|tomorrow|last|next|that|this|it was)\b/i.test(text)) return false;
  const draft = action.transactions[0];
  if (draft.transaction_type !== "income") return false;
  const dates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  const explicitDate = dates[0];
  if (dates.length > 1 || explicitDate && !isRealDate(explicitDate)) return false;
  const date = explicitDate ?? zonedYmd(ctx.now, ctx.profile.timezone);
  if (explicitDate ? draft.date !== date : draft.date && draft.date !== date) return false;
  const prose = explicitDate ? text.replace(explicitDate, "") : text;
  if (/[\p{Pd}\u2212+]\s*(?:(?:[a-z]{3}|GH₵|₵)\s*)?\d/iu.test(prose)) return false;
  const amounts = prose.match(/\d[\d,]*(?:\.\d{1,2})?/g) ?? [];
  const amount = amounts.length === 1 ? canonicalizeAmount(amounts[0]) : null;
  if (!amount || amount !== canonicalizeAmount(draft.amount)) return false;
  const currencies = new Set<string>();
  for (const match of [...prose.matchAll(/\b([a-z]{3})\s*(?=\d)/gi), ...prose.matchAll(/\d[\d,.]*\s*([a-z]{3})\b/gi)]) {
    const currency = match[1].toUpperCase();
    if (!["FOR", "THE", "AND", "NEW", "ADD", "LOG", "GOT"].includes(currency)) currencies.add(currency);
  }
  if (/GH₵|₵/.test(prose)) currencies.add("GHS");
  if (currencies.size > 1 || draft.currency !== ([...currencies][0] ?? ctx.profile.currency)) return false;
  const categories = new Set((prose.toLowerCase().match(/\p{L}+/gu) ?? []).map(word => normalizeCategory(word, "income")).filter(Boolean));
  const category = normalizeCategory(draft.category, "income");
  if (!category || category === "Refund" || categories.size !== 1 || !categories.has(category)) return false;
  if (category === "Gift" && (!/^(?:i\s+)?(?:received|got)\s+|\bincome\b/i.test(text.trim()) || /\bfor\b/i.test(text))) return false;
  const words = new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const grounded = (value: string | null | undefined) => !value || (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).length > 0 && (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).every(word => words.has(word) || ["a", "an", "the", "for", "on", "income"].includes(word) || normalizeCategory(word, "income") === category);
  return grounded(draft.description) && grounded(draft.payment_method) && grounded(draft.notes);
}

function groundedIndependentMutation(action: FinanceAction, text: string, ctx: ActionContext, categories: readonly CategoryRecord[] = []): boolean {
  if ((action.type !== "create_transaction" && action.type !== "set_budget") || /[?\n;]/.test(text) || paymentPurposeUnclear(text, "out", categories)) return false;
  const today = zonedYmd(ctx.now, ctx.profile.timezone);
  const period = /\b\d{4}-(?:0[1-9]|1[0-2])\b/.exec(text)?.[0] ?? today.slice(0, 7);
  const prose = text.replace(/\b\d{4}-\d{2}(?:-\d{2})?\b/g, "");
  const amounts = new Set((prose.match(/\d[\d,]*(?:\.\d{1,2})?/g) ?? []).map(value => canonicalizeAmount(value)).filter(Boolean));
  const currencies = new Set<string>();
  if (/(?:GH₵|₵)/i.test(text)) currencies.add("GHS");
  for (const match of [...prose.matchAll(/\b([a-z]{3})\s*(?=\d)/gi), ...prose.matchAll(/\d[\d,.]*\s*([a-z]{3})\b/gi)]) {
    const currency = match[1].toUpperCase();
    if (!["FOR", "THE", "AND"].includes(currency)) currencies.add(currency);
  }
  if (currencies.size > 1) return false;
  const currency = [...currencies][0] ?? ctx.profile.currency;
  const category = explicitExpenseCategory(prose, categories);
  if (!category) return false;
  if (action.type === "set_budget") {
    const requested = /\b(?:set|change|update|make|create|limit)\b.*\bbudget\b|^\s*budget\b/i.test(text);
    return requested && amounts.has(canonicalizeAmount(action.amount)) && action.currency === currency
      && normalizeCategory(action.category, "expense", categories) === category && action.period === period;
  }
  if (action.transactions.length !== 1 || /\b(?:budget|income|salary|gift|loan|lent|borrowed|repaid|repayment|refund|received|that was|this was)\b/i.test(text)) return false;
  const entry = prose.replace(/\b(?:GHS|USD|EUR|GBP)\b|GH₵|₵|\d[\d,]*(?:\.\d{1,2})?/gi, "").trim().replace(/[.!]+$/g, "").trim().replace(/^(?:a|an|my)\s+/i, "");
  if (!/\b(?:spent|paid|bought|cost|purchase|purchased)\b/i.test(text) && !normalizeCategory(entry, "expense", categories)) return false;
  const draft = action.transactions[0];
  if (draft.transaction_type !== "expense" || !amounts.has(canonicalizeAmount(draft.amount)) || draft.currency !== currency || normalizeCategory(draft.category, "expense", categories) !== category || draft.date && draft.date !== today && !text.includes(draft.date)) return false;
  const words = new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const grounded = (value: string | null | undefined) => !value || (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).length > 0 && (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).every(word => words.has(word) || ["a", "an", "the", "for", "on", "expense"].includes(word) || normalizeCategory(word, "expense") === category);
  return grounded(draft.description) && grounded(draft.payment_method) && grounded(draft.notes);
}

export async function paymentNoticeFocus(messages: MessageLog | null | undefined, ownerId: string, options: TurnOptions): Promise<ChatMessageRecord["paymentNotice"] | null> {
  if (options.newTopic) return undefined;
  if (options.channel !== "web") return undefined;
  if (options.replyToPayment) return options.replyToPayment;
  if (!messages) return undefined;
  const history = await messages.listRecent(ownerId, 3);
  const last = history.filter((item) => !options.excludeClientId || item.clientId !== options.excludeClientId).at(-1);
  if (last?.role !== "assistant" || last.channel !== "web" || (!last.paymentNotice && !isPaymentNoticeIntent(last.intent))) return undefined;
  return options.replyToPayment === null && last.paymentNotice
    ? { ...last.paymentNotice, requiresPurpose: false }
    : last.paymentNotice ?? null;
}

function closedNoticeAcknowledgement(text: string): string | null {
  const said = text.trim().toLowerCase().replace(/[.!]+$/g, "").trim();
  if (/^(?:thanks(?: a lot)?|thank you(?: very much)?|cheers)$/.test(said)) return "You're welcome.";
  return /^(?:ok|okay|got it|alright|all right|yes|yeah|yep|sure)$/.test(said) ? "Got it." : null;
}

function independentExpenseRequest(text: string, defaultCurrency: string, categories: readonly CategoryRecord[] = []): Extract<FinanceAction, { type: "create_transaction" }> | null {
  const match = /^i\s+(?:just\s+)?spent\s+(?:(GHS|GH₵|₵|[A-Z]{3})\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:(GHS|GH₵|₵|[A-Z]{3})\s+)?(?:on|for)\s+(.+?)[.!]?$/i.exec(text.trim());
  if (!match || /[\n;?]|\b(?:and|or|then|also|but|maybe|perhaps)\b/i.test(match[4])) return null;
  const amount = canonicalizeAmount(match[2]);
  const prefix = match[1]?.toUpperCase(), suffix = match[3]?.toUpperCase();
  const currencyOf = (value: string | undefined) => value === "GH₵" || value === "₵" ? "GHS" : value;
  if (prefix && suffix && currencyOf(prefix) !== currencyOf(suffix)) return null;
  const currency = currencyOf(prefix ?? suffix) ?? defaultCurrency;
  const category = explicitExpenseCategory(match[4], categories);
  if (!amount || !category || !/^[A-Z]{3}$/.test(currency) || match[4].length > 200) return null;
  return { type: "create_transaction", explicit: false, transactions: [{ transaction_type: "expense", amount, currency, category, description: match[4], payment_method: "", notes: "" }] };
}

async function earlierFocusedPurpose(messages: MessageLog | null | undefined, ownerId: string, message: BankMessage, text: string, excludeClientId?: string | null, categories: readonly CategoryRecord[] = []): Promise<string | null> {
  if (!messages) return null;
  const classification = text.trim().replace(/[.!]+$/g, "").replace(/^(?:(?:it was|it's|a|an)\s+)+/i, "");
  if (!normalizeCategory(classification, message.direction === "in" ? "income" : "expense", categories)) return null;
  const history = await messages.listRecent(ownerId, 20);
  const previous = [...history].reverse().find(item => item.role === "user" && item.paymentNotice?.bankMessageId === message.id && item.paymentNotice.requiresPurpose && (!excludeClientId || item.clientId !== excludeClientId)
    && item.body.trim().split(/\s+/).length > 1 && paymentPurposeNeedsClassification(item.body, message.direction, categories));
  return previous?.body.replace(/\s+/g, " ").trim().slice(0, 200) ?? null;
}

function purposeQuestionIntro(message: BankMessage, intro: string): string {
  return message.readBy === "model" || message.kind === "unknown"
    ? `This is a possible payment alert; please check its details in Review. ${intro}`
    : intro;
}

const NOTICE_FINANCIAL_MUTATIONS = new Set<FinanceAction["type"]>([
  "create_bill", "update_bill", "set_bill_active", "delete_bill", "create_account", "update_account",
  "update_profile_settings", "update_reminder_settings", "update_notification_settings",
  "create_transaction", "record_loan",
  "set_budget", "create_category", "delete_budget", "create_savings_goal", "update_savings_goal", "correct_transaction", "delete_transaction",
  "ignore_account", "answer_confirmation",
  "ask_next",
]);

const SERVICE_MANAGEMENT_WRITES = new Set<FinanceAction["type"]>([
  "create_category", "delete_budget",
  "create_bill", "update_bill", "set_bill_active", "delete_bill", "create_account", "update_account",
  "update_profile_settings", "update_reminder_settings", "update_notification_settings",
]);

export function actionsMayNeedCare(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (lower.length > 160) return true;
  if (/\b(?:but|also|and then|plus)\b/.test(lower)) return true;
  if ((lower.match(/\d+(?:[.,]\d+)?/g) ?? []).length >= 3) return true;
  if (/^(?:why|should|explain)\b/.test(lower)) return true;
  if (/\b(?:should i|what if|is it (?:ok|okay|wise)|worth it|better to|advice|recommend)\b/.test(lower)) return true;
  if (/^(?:no|nope|actually|wait|sorry)\b/.test(lower)) return true;
  if (/^(?:that|it|this)(?: one)? (?:was|is|wasn't|isn't)\b/.test(lower)) return true;
  if (/\b(?:wrong|instead|meant|mistake|change|edit|fix|correct|delete|remove)\b/.test(lower)) return true;
  if (/\b(?:owe[sd]?|lent|lend|borrow(?:ed)?|pa(?:y|id) (?:me |him |her |them )?back|repa(?:y|id)|split|chip(?:ped)? in|on (?:his|her|their|my) behalf)\b/.test(lower)) return true;
  if (/\b(?:budget|goal|afford|invest(?:ed|ment)?|sav(?:e|ing) (?:for|up))\b/.test(lower)) return true;
  return false;
}

type Turn = {
  text: string;
  ctx: ActionContext;
  deps: TurnDeps;
  ingest: IngestDeps | null;
  waiting: WaitingPayments | null;
  pending: string | null;
  context: ConversationContext | null;
  cue: ChatCue;
  open: string[];
  channel: Channel;
  purposeDetail?: string | null;
  lookedUp?: number;
  found?: { query: string; lines: string[] }[];
  sort?: SortState | null;
  unread?: "invalid" | "outage" | "account";
};

type SortState = { groups: SortGroup[]; asked: SortGroup | null; numbered: SortGroup[]; lines: string[] };

async function openSortGroups(sorter: MovementSorter | null | undefined, messages: MessageLog | null | undefined, ownerId: string, excludeClientId?: string | null): Promise<SortState | null> {
  if (!sorter || !messages) return null;
  const replies = (await messages.listRecent(ownerId, 8)).filter((item) => (!excludeClientId || item.clientId !== excludeClientId) && item.role === "assistant").slice(-3);
  const at = replies.findLastIndex((item) => (item.intent ?? "").startsWith("sort:") || SORT_QUESTION.test(item.body));
  if (at === -1 || replies.slice(at + 1).some((item) => item.newTopic || item.paymentNotice)) return null;
  const groups = await sorter.groups(ownerId);
  if (!groups.length) return null;
  const said = replies[at];
  const byIntent = askedGroupId(said.intent);
  const quoted = groups.map((group) => ({ group, at: said.body.lastIndexOf(`“${group.description}”`) })).filter((item) => item.at !== -1).sort((left, right) => right.at - left.at)[0]?.group;
  const asked = groups.find((group) => group.id === byIntent) ?? quoted ?? null;
  return { groups, asked, ...groupLines(groups, asked) };
}

function sortGuidance(sort: SortState): string {
  return [
    "Alfred is going through the Needs attention list from the Accounts page with them, one group of same-merchant payments at a time (imported history and card holds, not bank texts).",
    `The groups: ${sort.lines.join("; ")}.`,
    sort.asked ? "Alfred just asked about group 1." : "",
    "Answer for a group with file_movements and its number: outcome category with the category it was (an expense category for money out, an income category for money in; their word like \"netflix\" or \"groceries\" implies one), own_money when it's their own money moving between their accounts, wallets or cards, not_charged when card holds were cancelled, released or never charged, duplicate for repeats of the same payment.",
    "If they want to skip or don't know, use ask_next with skip true. If they ask a question about the payments, answer it and the group stays open. Never send them to the Accounts page to do this.",
  ].filter(Boolean).join(" ");
}

async function askSortGroup(ctx: ActionContext, sort: SortState | null, skip: boolean): Promise<TurnReply> {
  const groups = sort?.groups ?? (ctx.sorting ? await ctx.sorting.groups(ctx.profile.profileId) : []);
  const current = sort?.asked ?? null;
  const group = skip ? nextGroup(groups, current?.id ?? null) : current ?? groups[0];
  if (!group) return { kind: "text", text: "There's nothing left on the Needs attention list to sort.", intent: "sort:done" };
  if (skip && group.id === current?.id) return { kind: "text", text: "That's the last group left. It stays on the Needs attention list until you tell me what it was.", intent: "sort:done" };
  const intro = sort ? "" : groups.length > 1 ? `Let's go through them here, a merchant at a time, biggest first. ` : "";
  return { kind: "text", text: `${intro}${groupQuestion(group, groups.length)}`, intent: sortIntent(group) };
}

async function fileMovements(action: Extract<FinanceAction, { type: "file_movements" }>, turn: Turn): Promise<TurnReply> {
  const { ctx } = turn;
  const group = turn.sort?.numbered[action.group - 1];
  if (!ctx.sorting || !group) return askSortGroup(ctx, turn.sort ?? null, false);
  const categories = await readCategories(ctx.store, ctx.profile.profileId);
  const type = group.direction === "in" ? "income" : "expense";
  let outcome: SortOutcome;
  if (action.outcome === "category") {
    const category = action.category ? normalizeCategory(action.category, type, categories) : null;
    if (!category) {
      return { kind: "text", intent: sortIntent(group),
        text: `Which ${type} category should ${group.count === 1 ? "it" : "they"} go under: ${categoryList(type, categories).join(", ")}? Or say a new one and I'll create it.` };
    }
    outcome = { status: "confirmed", category };
  } else {
    outcome = { status: action.outcome === "duplicate" ? "duplicate" : "excluded" };
  }
  if (groundedOutcome(turn.text, group, outcome, categories)) {
    const filed = await fileAndAskNext(ctx.sorting, ctx.profile.profileId, turn.sort?.groups ?? null, group.id, outcome, `chat-sort-${ctx.updateId}-${group.id}`);
    return { kind: "text", text: filed.text, intent: filed.next ? sortIntent(filed.next) : "sort:done" };
  }
  return { ...(await saveConfirmation(ctx, `File ${describeGroup(group)} ${outcomeWords(outcome, group)}?`, {
    type: "file_movements", originUpdateId: String(ctx.updateId), groupId: group.id, status: outcome.status, category: outcome.status === "confirmed" ? outcome.category : null,
  })), intent: "file_movements" };
}

export function nothingWaiting(attention: AttentionSummary | null | undefined): string {
  if (!attention?.total) return "Nothing is waiting for a label right now. Tell me what you spent, or ask how the month is going.";
  return `No bank texts are waiting for a label, but ${attentionLine(attention)} Open Accounts, then Needs attention, to sort them.`;
}

export const OUTAGE_INTRO = "My thinking is running slow right now, so I couldn't take that in. Tap an answer below, or send it again in a minute. Nothing was saved.";

export const ACCOUNT_OUTAGE_INTRO = "I can't think right now: the service I use to understand messages is switched off on my side. It's nothing you did. Tap an answer below and it still works. Nothing was saved.";

async function filedCheckIn(ctx: ActionContext): Promise<{ milestone?: MilestoneNote }> {
  const milestone = await ctx.checkIn?.("log").catch(() => null);
  return milestone ? { milestone } : {};
}

async function perform(action: FinanceAction, turn: Turn): Promise<TurnReply> {
  const { ctx, ingest, waiting } = turn;
  const working = actionStep(action);
  if (working) ctx.progress?.(working);
  if (action.type === "label_payments") {
    const resolved = waiting ? resolvedFrom(action.answers, waiting.listed) : [];
    const answers = turn.purposeDetail ? resolved.map(answer => answer.label.kind === "category" ? { ...answer, label: { ...answer.label, description: turn.purposeDetail } } : answer) : resolved;
    const said = turn.purposeDetail ? `${turn.text}\n${turn.purposeDetail}` : turn.text;
    const labelled = ingest && waiting ? await applyResolved(ingest, ctx.profile, said, answers, waiting) : null;
    if (!labelled && ingest && waiting?.current) {
      const again = await askAgain(ingest, ctx.profile, waiting.current, "I couldn't match that to a payment.");
      return { kind: "text", text: again.text, intent: "bank:label", buttons: again.buttons };
    }
    return { kind: "text", text: labelled?.text ?? UNMATCHED_LABEL, intent: "bank:label", buttons: labelled?.buttons, ...(labelled?.filed ? await filedCheckIn(ctx) : {}) };
  }
  if (action.type === "ask_next") {
    const asked = ingest && !(action.skip && turn.sort) ? await askNextReply(ingest, ctx.profile) : null;
    if (asked) return { kind: "text", text: asked.text, intent: "bank:label", buttons: asked.buttons };
    if (ctx.sorting) {
      const sorted = await askSortGroup(ctx, turn.sort ?? null, Boolean(action.skip));
      if (sorted.intent !== "sort:done" || turn.sort) return sorted;
    }
    return { kind: "text", text: nothingWaiting(turn.cue.attention), intent: "ask_next" };
  }
  if (action.type === "file_movements") return fileMovements(action, turn);
  if (action.type === "set_up_texts") return { kind: "text", ...setupOffer(ctx.userAgent, bankTextsOn()), intent: "set_up_texts" };
  if (action.type === "answer_confirmation") {
    if (!turn.pending) return { kind: "text", text: "There's nothing waiting for a yes or no right now. What would you like me to do?", intent: "answer_confirmation" };
    const decided = await decidePending({ decision: action.decision, actionId: turn.pending, chatId: null }, ctx);
    return { ...settledReply(decided), intent: decided.actionId ? "create_transaction" : "answer_confirmation" };
  }
  const delivery = await handleAction(action, { ...ctx, conversation: turn.context });
  if (turn.unread) return { ...delivery, intent: intentOf(shownAs(action)) };
  if (!turn.lookedUp && turn.deps.voice) ctx.progress?.("Putting it into words");
  const voiced = turn.lookedUp ? groundedInLookups(delivery, turn) : await voiceDelivery(turn.deps.voice, action, delivery, {
    userText: turn.text,
    profile: ctx.profile,
    channel: turn.channel,
    cue: turn.cue,
    state: stateLines(turn),
  });
  return { ...voiced, intent: intentOf(shownAs(action)) };
}

function stateLines(turn: Turn): string[] {
  const count = turn.waiting?.all.length ?? 0;
  const asked = asksAboutAccounts(turn.text);
  return [
    ...(count > 0 ? [`${count === 1 ? "One payment from their bank texts is" : `${count} payments from their bank texts are`} waiting for them to say what ${count === 1 ? "it was" : "they were"}.`] : []),
    ...(turn.cue.attention && asked ? [attentionLine(turn.cue.attention)] : []),
    ...turn.open,
  ];
}

function settledReply(settled: Settled): TurnReply {
  const shared = { text: settled.text, context: settled.context, receipts: settled.receipts, ...(settled.buttons ? { buttons: settled.buttons } : {}), ...(settled.milestone ? { milestone: settled.milestone } : {}) };
  return settled.actionId ? { kind: "confirm", actionId: settled.actionId, ...shared, intent: "create_transaction" } : { kind: "text", ...shared };
}

function combine(parts: TurnReply[], action: InterpretedAction): TurnReply {
  if (parts.length === 1) return parts[0];
  const text = parts.map((part) => part.text).join("\n\n");
  const confirm = [...parts].reverse().find((part) => part.kind === "confirm");
  const buttons = [...parts].reverse().find((part) => part.buttons?.length)?.buttons;
  const context = [...parts].reverse().find((part) => part.context)?.context;
  const chart = parts.find((part) => part.chart)?.chart;
  const receipts = parts.flatMap((part) => part.receipts ?? []);
  const milestone = parts.find((part) => part.milestone)?.milestone;
  const setupGuide = confirm?.kind === "confirm" ? undefined : parts.find((part) => part.setupGuide)?.setupGuide;
  const intent = action.type === "several" ? action.actions.map((item) => intentOf(shownAs(item))).join("+").slice(0, 60) : parts[0].intent;
  const base = confirm?.kind === "confirm" ? { kind: "confirm" as const, text, actionId: confirm.actionId } : { kind: "text" as const, text };
  return { ...base, ...(context ? { context } : {}), ...(chart ? { chart } : {}), ...(receipts.length ? { receipts } : {}), ...(buttons ? { buttons } : {}), ...(setupGuide ? { setupGuide } : {}), ...(milestone ? { milestone } : {}), intent };
}

function isConfirmation(action: InterpretedAction): boolean {
  const first = action.type === "several" ? action.actions[0] : action;
  return first?.type === "answer_confirmation" && first.decision === "confirm";
}

async function alfredsOpenQuestion(messages: MessageLog | null | undefined, ownerId: string, excludeClientId?: string | null): Promise<string | null> {
  if (!messages) return null;
  const recent = (await messages.listRecent(ownerId, 4)).filter((item) => !excludeClientId || item.clientId !== excludeClientId);
  const last = recent.at(-1);
  if (last?.role !== "assistant" || last.paymentNotice || /^bank:/.test(last.intent ?? "")) return null;
  const body = last.body.replace(/\s+/g, " ").trim();
  return body.endsWith("?") || OFFERED.test(body) ? body.slice(0, 400) : null;
}

const OFFERED = /\b(?:say yes|confirm or cancel|reply (?:with )?(?:confirm|yes)|confirm (?:that|this|it)|shall I|should I|do you want me|want me to|I'll (?:save|file|record|log) (?:it|them|that|those|both))\b/i;

async function openProposalText(messages: MessageLog | null | undefined, ctx: ActionContext, bankMessageId: string, excludeClientId?: string | null): Promise<string | null> {
  if (!messages || !(await openLabelProposal(ctx, bankMessageId))) return null;
  const recent = (await messages.listRecent(ctx.profile.profileId, 8)).filter((item) => !excludeClientId || item.clientId !== excludeClientId);
  return [...recent].reverse().find((item) => item.role === "assistant" && item.body.startsWith("Here's how I read"))?.body ?? null;
}

async function saidAboutPayment(messages: MessageLog | null | undefined, ownerId: string, bankMessageId: string, excludeClientId?: string | null): Promise<string[]> {
  if (!messages) return [];
  const recent = (await messages.listRecent(ownerId, 12)).filter((item) => !excludeClientId || item.clientId !== excludeClientId);
  return recent.filter((item) => item.role === "user" && item.paymentNotice?.bankMessageId === bankMessageId)
    .map((item) => item.body.replace(/\s+/g, " ").trim().slice(0, 300)).slice(-3);
}

async function alfredAskedAboutPayment(messages: MessageLog | null | undefined, ownerId: string, excludeClientId?: string | null): Promise<boolean> {
  if (!messages) return false;
  const replies = (await messages.listRecent(ownerId, 8)).filter((item) => (!excludeClientId || item.clientId !== excludeClientId) && item.role === "assistant").slice(-3);
  const asked = replies.findLastIndex((item) => /^bank:/.test(item.intent ?? "") && item.body.includes("?"));
  return asked !== -1 && replies.slice(asked + 1).every((item) => !item.newTopic && !/^bank:/.test(item.intent ?? "") && !item.paymentNotice);
}

function lookupTrace(item: { query: string; lines: string[] }): string {
  const first = item.lines[0] ?? "";
  return `look_up:${item.query.split(",")[0]}:${/^(\d+) matching\b/.exec(first)?.[1] ?? (NOTHING_FOUND.test(first) ? "0" : "?")}`;
}

const NOTHING_FOUND = /^(?:0 matching\b.*|No (?:loans|notes)\b.*matching that\.)$/i;

function groundedInLookups(delivery: Delivery, turn: Turn): Delivery {
  if (delivery.kind !== "text") return delivery;
  const results = (turn.found ?? []).flatMap((item) => item.lines);
  if (keepsFacts(delivery.text, [...results, derivedFigures(results), turn.text, turn.cue.snapshot].join("\n"))) return delivery;
  logInfo("lookup_reply_rejected", { userId: turn.ctx.profile.profileId });
  return { ...delivery, text: plainFindings(turn.found ?? []) };
}

const FIGURE = /\d[\d,]*(?:\.\d+)?/g;

export function derivedFigures(lines: string[]): string {
  const totals = [...new Set(lines.filter((line) => /^Total /.test(line)).flatMap((line) => (line.match(FIGURE) ?? []).map((value) => Number(value.replace(/,/g, "")))))].slice(0, 20);
  const out: string[] = [];
  for (const a of totals) for (const b of totals) {
    if (a === b) continue;
    const gap = Math.abs(a - b);
    out.push(gap.toFixed(2), (a + b).toFixed(2));
    if (b > 0) {
      const change = (gap / b) * 100;
      out.push(String(Math.round(change)), change.toFixed(1));
    }
  }
  return out.join(" ");
}

function shortDay(day: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : day;
}

export function plainFindings(found: { query: string; lines: string[] }[]): string {
  const sentences = found.flatMap(({ query, lines }) => {
    const useful = [...new Set(lines)].filter((line) => !NOTHING_FOUND.test(line));
    if (!/^transactions\b/.test(query)) return useful.filter((line) => !line.includes(" · ")).slice(0, 4).map((line) => (/[.!?]$/.test(line) ? line : `${line}.`));
    const range = query.match(/(\S+) to (\S+)$/);
    const when = range ? (range[1] === "…" ? `Up to ${shortDay(range[2])}` : range[2] === "…" ? `Since ${shortDay(range[1])}` : `From ${shortDay(range[1])} to ${shortDay(range[2])}`) : "Altogether";
    const totals = useful.filter((line) => /^Total /.test(line)).map((line) => line.replace(/^Total expense: /, "you spent ").replace(/^Total income: /, "you received ").replace(/^Total set aside: /, "you put aside ").replace(/^Total (\w+): /, "$1 came to "));
    return [totals.length ? `${when}, ${totals.join(" and ")}.` : `${when}, nothing matched.`];
  });
  return sentences.every((line) => /nothing matched\.$/.test(line)) || sentences.length === 0 ? "I couldn't find anything like that in your records." : sentences.join(" ");
}

function withoutDetails(label: Proposal["label"]): Proposal["label"] {
  const plain: Record<string, unknown> = { ...label };
  for (const key of ["description", "note"]) if (key in plain) plain[key] = null;
  return plain as Proposal["label"];
}

async function recentlySaid(messages: MessageLog | null | undefined, ownerId: string, excludeClientId?: string | null): Promise<string[]> {
  if (!messages) return [];
  const recent = (await messages.listRecent(ownerId, 12)).filter((item) => item.role === "user" && (!excludeClientId || item.clientId !== excludeClientId));
  return recent.slice(-4).map((item) => item.body.slice(0, 300));
}
