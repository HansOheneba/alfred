import { LIMITS, type StudioSettings, type UserProfile } from "@/lib/config";
import { createSupabaseBillStore, type BillStore } from "@/lib/finance/bills";
import { createSupabaseSorter, type MovementSorter } from "@/lib/conversation/sorting";
import { stepper, type Progress } from "@/lib/conversation/steps";
import { createSupabaseAccountManagementStore, type AccountManagementStore } from "@/lib/accounts/management";
import { createSupabasePreferenceManagementStore, type PreferenceManagementStore } from "@/lib/accounts/preference-management";
import { createSupabaseLearningLog, type LearningLog } from "@/lib/learning/log";
import { authorizeUser } from "@/lib/security/authorization";
import { claimUpdate, completeUpdate } from "@/lib/security/idempotency";
import { interpretMessage, meteredCompletion, type InterpretRequest } from "@/lib/ai/model";
import { modelMeter } from "@/lib/backoffice/model-calls";
import { createVoice, type Voice } from "@/lib/ai/voice";
import { createSupabaseNotebookStore, type NotebookStore } from "@/lib/notebook/store";
import { createSupabasePeopleStore, payeeNamesFrom, type PeopleStore } from "@/lib/people/store";
import { createSupabaseLoanStore, type LoanStore } from "@/lib/finance/loans";
import { bankAccess, loggedAutomatically, type IngestDeps } from "@/lib/bank/ingest";
import { noticeKey, redrawNotices } from "@/lib/bank/notices";
import { chooseLabel, currentQuestion, proposedLabelApplier } from "@/lib/bank/reply";
import { parseLabelCallback } from "@/lib/bank/notify";
import { answerTransferConversation } from "@/lib/bank/transfer-conversation";
import { createTransferConversationDeps, type TransferConversationDeps } from "@/lib/bank/own-transfers";
import { createPaymentResolutionDeps, type PaymentResolutionDeps } from "@/lib/bank/payment-resolutions";
import { answerPaymentResolution } from "@/lib/bank/payment-resolution-conversation";
import { chatChoices, type ChatChoice } from "@/lib/accounts/chat-choices";
import { createSupabaseBankStore, type BankStore } from "@/lib/bank/store";
import { withBankIngestTransaction } from "@/lib/supabase/connection";
import { type ActionContext, type SaveReceipt } from "@/lib/finance/action-router";
import { categoryList, countsAsSpending, normalizeCategory, readCategories } from "@/lib/finance/categories";
import { ALONE, answerLookalike, asksSameAs, parseSameAsChoice, sameAsChoice, transferQuestionFor } from "@/lib/bank/lookalikes";
import { ANOTHER_CATEGORY, anotherCategoryButtons, asksMerchant, merchantChoice, parseMerchantChoice } from "@/lib/finance/merchants";
import { decidePending, openConfirmationFor } from "@/lib/finance/pending";
import { replacedByNewerCard } from "@/lib/finance/replaced-cards";
import { newActionId, newTransactionId } from "@/lib/finance/ids";
import { AHEAD_ANSWERS, OPEN_CARD_ANSWERS, PLAIN_ANSWERS } from "@/lib/finance/said-day";
import { pendingPayloadSchema, type InterpretedAction } from "@/lib/finance/schemas";
import { converse, paymentNoticeFocus, type TurnReply } from "@/lib/conversation/turn";
import { trackTurnData } from "@/lib/conversation/turn-data";
import type { FinanceStore } from "@/lib/finance/store";
import { userFacingError } from "@/lib/telegram/messages";
import type { ConversationContext } from "@/lib/finance/conversation";
import { clientTurnUpdateId, isPaymentNoticeIntent, type ChatMessageRecord, type MessageLog } from "@/lib/accounts/messages";
import { zonedYmd } from "@/lib/finance/dates";
import type { MilestoneNote } from "@/lib/milestones/progress";
import { postMilestone, stampToday, type CheckinSource } from "@/lib/milestones/store";
import { logError } from "@/lib/log";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { ACCOUNT_RULE_INTENT_GUIDANCE, createAccountRuleBotDeps, handleAccountRuleBotCommand, isAccountRuleCommand, isScopedAccountRuleIntent, type AccountRuleBotDeps } from "@/lib/account-rules/bot-command";
import { bankTextsOn } from "@/lib/bank/switch";

export const STUDIO_CHAT_ID = 0;

export type StudioTurn =
  | { userId: number; text: string; replyToPayment?: ChatMessageRecord["paymentNotice"] | null; newTopic?: boolean }
  | { userId: number; decision: "confirm" | "cancel"; actionId: string };

export type StudioResult = {
  text: string;
  actionId?: string;
  context?: ConversationContext;
  messages?: ChatMessageRecord[];
  pending?: boolean;
  /** Answer buttons for the payment Alfred just asked about. */
  choices?: ChatChoice[][];
  ledgerChanged?: boolean;
  /** The Yes/No card a typed yes or no answered in this turn. */
  settledActionId?: string;
};

export type StudioDeps = {
  bills?: BillStore | null;
  accountManagement?: AccountManagementStore | null;
  preferences?: PreferenceManagementStore | null;
  settings: StudioSettings;
  store: FinanceStore;
  interpret: (request: InterpretRequest) => Promise<InterpretedAction>;
  now: () => Date;
  createId: () => string;
  createActionId: () => string;
  nextUpdateId?: () => number;
  messages?: MessageLog | null;
  voice?: Voice | null;
  bank?: BankStore | null;
  loans?: LoanStore | null;
  people?: PeopleStore | null;
  /** What Alfred has learnt about the person. */
  notebook?: NotebookStore | null;
  /** Corrections and turn traces, for learning and measuring. */
  learning?: LearningLog | null;
  accountRuleCommands?: AccountRuleBotDeps | null;
  /** Deterministic, owner-scoped pairing of the two captured bank alerts. */
  transferConversations?: TransferConversationDeps | null;
  paymentResolutions?: PaymentResolutionDeps | null;
  /** Draws these texts' cards in Chat again, after an answer changed how they stand. */
  redrawNotices?: ((ownerId: string, bankIds: string[]) => Promise<unknown>) | null;
  /** Runs work as one database change under the person's bank-text lock, the one incoming texts take. */
  bankLock?: (<T>(ownerId: string, work: () => Promise<T>) => Promise<T>) | null;
  /** The Accounts page's Needs attention list, for sorting it in chat. */
  sorting?: MovementSorter | null;
  /** Hears what Alfred is doing, for the live step shown while a reply is worked out. */
  progress?: Progress | null;
  /** Stamps today for Milestones; the card to show when it's the first check-in of the day. */
  checkIn?: ((ownerId: string, timezone: string, now: Date, source: CheckinSource) => Promise<MilestoneNote | null>) | null;
};

export async function handleStudioTurn(input: StudioTurn, deps: StudioDeps): Promise<StudioResult> {
  const profile = authorizeUser(input.userId, {
    authorizedUserIds: deps.settings.authorizedUserIds,
    google: deps.settings.google,
    currency: deps.settings.currency,
    timezone: deps.settings.timezone,
  });
  if (!profile) return { text: "That user is not authorized for this console." };
  return handleProfileTurn(
    profile,
    "text" in input ? { text: input.text, replyToPayment: input.replyToPayment, newTopic: input.newTopic } : { decision: input.decision, actionId: input.actionId },
    deps,
  );
}

export async function handleProfileTurn(
  profile: UserProfile,
  input:
    | { text: string; clientId?: string; replyToPayment?: ChatMessageRecord["paymentNotice"] | null; newTopic?: boolean; remember?: true }
    | { decision: "confirm" | "cancel"; actionId: string; clientId?: string }
    | { choice: string; clientId?: string; replyToPayment?: ChatMessageRecord["paymentNotice"] | null; remember?: true },
  deps: StudioDeps,
): Promise<StudioResult> {
  const tracked = trackTurnData(deps);
  deps = tracked.deps;
  const now = deps.now();
  const clientId = input.clientId;
  const updateId = clientId ? clientTurnUpdateId(clientId) : (deps.nextUpdateId?.() ?? now.getTime());
  const claim = await claimUpdate(deps.store, {
    updateId,
    userId: profile.profileId,
    now,
    staleMs: LIMITS.processingStaleMs,
  });
  // A recovered failed/stale turn may have committed a write before its reply was lost.
  const ledgerChanged = () => tracked.changed() || (claim.kind === "claimed" && claim.recovered === true);
  const saved = async () =>
    clientId && deps.messages ? ordered(await deps.messages.listByClientId(profile.profileId, clientId)) : [];
  if (claim.kind === "replay") {
    const pendingId = claim.pendingActionId;
    const pending = pendingId ? await deps.store.getPendingAction(pendingId, profile.profileId) : null;
    const stillPending =
      pending?.status === "pending" &&
      pending.userId === profile.profileId &&
      pending.chatId === String(STUDIO_CHAT_ID);
    const messages = await saved();
    return stillPending && pendingId
      ? { text: claim.reply, actionId: pendingId, messages, ledgerChanged: messages.find((message) => message.role === "assistant")?.ledgerChanged ?? true }
      : { text: claim.reply, messages, ledgerChanged: messages.find((message) => message.role === "assistant")?.ledgerChanged ?? true };
  }
  if (claim.kind !== "claimed") {
    return { text: "That request is already being handled. Try again in a moment.", pending: true };
  }

  const existing = await saved();
  const alreadyAnswered = existing.some((message) => message.role === "user") && existing.some((message) => message.role === "assistant");
  if (alreadyAnswered) {
    const assistant = existing.find((message) => message.role === "assistant");
    const text = assistant?.body ?? "";
    await completeUpdate(deps.store, claim.rowNumber, { reply: text }, deps.now());
    return { text, messages: existing, ledgerChanged: assistant?.ledgerChanged ?? true };
  }

  const ctx: ActionContext = {
    bills: deps.bills ?? null,
    accountManagement: deps.accountManagement ?? null,
    preferences: deps.preferences ?? null,
    profile,
    store: deps.store,
    now,
    updateId,
    chatId: STUDIO_CHAT_ID,
    confirmTransactions: deps.settings.confirmTransactions,
    fromScreenshot: deps.settings.fromScreenshot === true,
    picture: deps.settings.picture ?? null,
    userAgent: deps.settings.userAgent ?? null,
    pendingTtlMs: LIMITS.pendingTtlMs,
    createId: deps.createId,
    createActionId: deps.createActionId,
    loans: deps.loans ?? null,
    people: deps.people ?? null,
    payeeNames: deps.bank ? () => payeeNamesFrom(deps.bank!, profile.profileId) : undefined,
    bank: deps.bank ? bankAccess(deps.bank, deps.notebook, profile.profileId) : null,
    notebook: deps.notebook ?? null,
    learning: deps.learning ?? null,
    sorting: deps.sorting ?? null,
    progress: stepper(deps.progress),
    checkIn: deps.checkIn ? (source) => deps.checkIn!(profile.profileId, profile.timezone, now, source) : null,
  };
  // Chat answers file once unless "Always for …" was switched on.
  ctx.rememberPayee = "remember" in input && input.remember === true;
  const labelling = ingestFor(deps, now, ctx.rememberPayee);
  ctx.labelPayments = labelling ? proposedLabelApplier(labelling, profile) : null;

  let result: StudioResult;
  try {
    result =
      "text" in input
        ? await answerText(input.text, ctx, deps, clientId, ledgerChanged, input.replyToPayment, input.newTopic)
        : "choice" in input
          ? await answerChoice(input.choice, ctx, deps, clientId, ledgerChanged, input.replyToPayment, input.remember === true)
          : await answerDecision(input, ctx, deps, clientId, ledgerChanged);
  } catch (error) {
    logError("studio_action", error);
    if (clientId) {
      await deps.store
        .updateProcessedUpdate(claim.rowNumber, {
          status: "failed",
          processedAt: deps.now().toISOString(),
          resultReference: JSON.stringify({ reply: userFacingError(error) }),
        })
        .catch((updateError) => logError("studio_claim", updateError));
      throw error;
    }
    result = { text: userFacingError(error) };
  }

  await completeUpdate(
    deps.store,
    claim.rowNumber,
    { reply: result.text, pendingActionId: result.actionId, context: result.context },
    deps.now(),
  );
  return { ...result, ledgerChanged: ledgerChanged() };
}

async function respond(
  text: string,
  ctx: ActionContext,
  deps: StudioDeps,
  clientId?: string,
  replyToPayment?: ChatMessageRecord["paymentNotice"] | null,
  newTopic?: boolean,
): Promise<TurnReply> {
  if (isAccountRuleCommand(text)) return { kind: "text", text: await handleAccountRuleBotCommand(text, ctx.profile.profileId, String(STUDIO_CHAT_ID), deps.accountRuleCommands) ?? "Use /rule help for the fixed command syntax.", intent: "account-rule:command" };
  if (isScopedAccountRuleIntent(text)) return { kind: "text", text: ACCOUNT_RULE_INTENT_GUIDANCE, intent: "account-rule:guidance" };
  if (!newTopic && replyToPayment) {
    const resolution = await answerPaymentResolution({ text, ownerId: ctx.profile.profileId, focus: replyToPayment,
      clientId, messages: deps.messages, service: deps.paymentResolutions });
    if (resolution) return resolution;
    const transfer = await answerTransferConversation({ text, ownerId: ctx.profile.profileId, focus: replyToPayment,
      clientId, messages: deps.messages, service: deps.transferConversations });
    if (transfer) return transfer;
  }
  return converse(text, ctx, deps, { channel: "web", excludeClientId: clientId, replyToPayment, newTopic });
}

function ordered(rows: ChatMessageRecord[]): ChatMessageRecord[] {
  return [...rows].sort((left, right) => {
    const byTime = left.createdAt.localeCompare(right.createdAt);
    if (byTime !== 0) return byTime;
    if (left.role !== right.role) return left.role === "user" ? -1 : 1;
    return left.id.localeCompare(right.id);
  });
}

async function answerText(
  text: string,
  ctx: ActionContext,
  deps: StudioDeps,
  clientId?: string,
  ledgerChanged: () => boolean = () => false,
  replyToPayment?: ChatMessageRecord["paymentNotice"] | null,
  newTopic?: boolean,
): Promise<StudioResult> {
  const savedUser = clientId && deps.messages ? (await deps.messages.listByClientId(ctx.profile.profileId, clientId)).find((item) => item.role === "user") : undefined;
  const isNewTopic = savedUser ? savedUser.newTopic === true : newTopic === true;
  const boundPayment = isNewTopic ? null : await bindPaymentReply(deps, ctx.profile.profileId, clientId, replyToPayment);
  if (deps.messages && clientId) {
    await deps.messages.append({
      ownerId: ctx.profile.profileId,
      role: "user",
      body: text,
      channel: "web",
      clientId,
      paymentNotice: boundPayment ?? undefined,
      newTopic: isNewTopic || undefined,
    });
  }
  const delivery = await respond(text, ctx, deps, clientId, boundPayment, isNewTopic);
  if (deps.messages) {
    if (!clientId) {
      await deps.messages.append({ ownerId: ctx.profile.profileId, role: "user", body: text, channel: "web", paymentNotice: boundPayment ?? undefined, newTopic: isNewTopic || undefined });
    }
    await deps.messages.append({
      ownerId: ctx.profile.profileId,
      role: "assistant",
      body: delivery.text,
      channel: "web",
      clientId,
      intent: delivery.intent ?? null,
      chart: delivery.chart ?? null,
      ledgerChanged: ledgerChanged(),
      paymentNotice: delivery.paymentNotice,
      newTopic: delivery.newTopic,
      receipts: delivery.receipts,
      setupGuide: delivery.setupGuide,
    });
  }
  const milestone = await milestoneCard(deps, ctx, delivery.milestone);
  const messages =
    clientId && deps.messages ? [...ordered(await deps.messages.listByClientId(ctx.profile.profileId, clientId)), ...milestone] : undefined;
  return delivery.kind === "confirm"
    ? { text: delivery.text, actionId: delivery.actionId, context: delivery.context, messages, ...(delivery.buttons ? { choices: chatChoices(delivery.buttons) } : {}) }
    : { text: delivery.text, context: delivery.context, messages, choices: chatChoices(delivery.buttons), ...(delivery.settledActionId ? { settledActionId: delivery.settledActionId } : {}) };
}

function ingestFor(deps: StudioDeps, now: Date, remember = false): IngestDeps | null {
  return deps.bank
    ? { bank: deps.bank, ledger: deps.store, now, createId: deps.createId, loans: deps.loans ?? undefined, people: deps.people, remember }
    : null;
}

/** A tapped answer button: files the payment without a model call, then asks the next one. */
async function answerChoice(choice: string, ctx: ActionContext, deps: StudioDeps, clientId?: string, ledgerChanged: () => boolean = () => false, replyToPayment?: ChatMessageRecord["paymentNotice"] | null, remember = false): Promise<StudioResult> {
  const merchant = parseMerchantChoice(choice);
  if (merchant) return answerMerchant(merchant, ctx, deps, clientId, ledgerChanged);
  const lookalike = parseSameAsChoice(choice);
  if (lookalike) return answerSameAs(lookalike, ctx, deps, clientId);
  ctx.progress?.("Filing that payment");
  const ingest = ingestFor(deps, ctx.now, remember);
  // The card the tap came from: Chat sends each card's own binding, so a tap on an older card answers that card.
  const bound = await bindPaymentReply(deps, ctx.profile.profileId, clientId, replyToPayment);
  const focus = await paymentNoticeFocus(deps.messages, ctx.profile.profileId, { channel: "web", excludeClientId: clientId, replyToPayment: bound });
  const transferChoice = parseLabelCallback(choice);
  if (transferChoice?.code === "t") {
    // Between my accounts on a text already logged: it stops counting as income or spending.
    const target = await deps.bank?.getMessage(ctx.profile.profileId, transferChoice.messageId);
    if (ingest && target && loggedAutomatically(target)) return answerMovedBetween(choice, target.id, ingest, ctx, deps, clientId, ledgerChanged, remember);
    // When the saved accounts show the other side, the two texts are linked as one transfer.
    if (deps.transferConversations && focus && transferChoice.messageId === focus.bankMessageId) {
      const context = await deps.transferConversations.inspect(ctx.profile.profileId, focus.bankMessageId).catch(() => null);
      if (context?.status === "candidate" || context?.status === "paired") return answerText("Between my accounts", ctx, deps, clientId, ledgerChanged, focus);
    }
  }
  const chosen = !ingest || focus !== undefined && !focus?.requiresPurpose
    ? null
    : await chooseLabel(ingest, ctx.profile, choice, focus ? { learn: remember, messageId: focus.bankMessageId, next: false } : { learn: remember });
  // The exact question stays bound after rejection or settlement, so a later
  // bare reply cannot switch to an older question or confirmation.
  const focused = focus ? await deps.bank?.getMessage(ctx.profile.profileId, focus.bankMessageId) : null;
  const paymentNotice = focus?.requiresPurpose
    ? { ...focus, requiresPurpose: Boolean(focused?.ownerId === ctx.profile.profileId && focused.status === "needs_label") }
    : undefined;
  const said = chosen?.said ?? "Label";
  const text = chosen?.reply.text ?? "That button is no longer valid.";
  // The answered card is drawn again as it now stands, so it closes while other waiting cards keep their buttons.
  const filed = focus?.requiresPurpose && !paymentNotice?.requiresPurpose && text.startsWith("✓") ? focus.bankMessageId : null;
  if (filed) await deps.redrawNotices?.(ctx.profile.profileId, [filed])?.catch((error) => logError("bank_notice_redraw", error));
  if (deps.messages) {
    await deps.messages.append({ ownerId: ctx.profile.profileId, role: "user", body: said, channel: "web", clientId, paymentNotice: focus ?? undefined });
    await deps.messages.append({ ownerId: ctx.profile.profileId, role: "assistant", body: text, channel: "web", clientId, intent: "bank:label", ledgerChanged: ledgerChanged(), paymentNotice, newTopic: focus !== undefined || undefined });
  }
  const card = filed && deps.messages ? await deps.messages.listByClientId(ctx.profile.profileId, noticeKey(ctx.profile.profileId, filed)) : [];
  const messages =
    clientId && deps.messages ? [...card, ...ordered(await deps.messages.listByClientId(ctx.profile.profileId, clientId))] : undefined;
  return { text, messages, choices: chatChoices(chosen?.reply.buttons) };
}

/** Between my accounts on a card already logged: the entry stops counting, the card is drawn again, and Alfred says so. */
async function answerMovedBetween(choice: string, bankId: string, ingest: IngestDeps, ctx: ActionContext, deps: StudioDeps, clientId?: string, ledgerChanged: () => boolean = () => false, remember = false): Promise<StudioResult> {
  const ownerId = ctx.profile.profileId;
  const move = () => chooseLabel(ingest, ctx.profile, choice, { learn: remember, messageId: bankId, next: false });
  const chosen = deps.bankLock ? await deps.bankLock(ownerId, move) : await move();
  const text = chosen?.reply.text ?? "That button is no longer valid.";
  const moved = text.startsWith("✓");
  if (moved) await deps.redrawNotices?.(ownerId, [bankId])?.catch((error) => logError("bank_notice_redraw", error));
  if (deps.messages) {
    await deps.messages.append({ ownerId, role: "user", body: chosen?.said ?? "Between my accounts", channel: "web", clientId });
    await deps.messages.append({ ownerId, role: "assistant", body: text, channel: "web", clientId, intent: "bank:label", ledgerChanged: moved || ledgerChanged() });
  }
  const card = moved && deps.messages ? await deps.messages.listByClientId(ownerId, noticeKey(ownerId, bankId)) : [];
  const messages = clientId && deps.messages ? [...card, ...ordered(await deps.messages.listByClientId(ownerId, clientId))] : undefined;
  return { text, messages, choices: [], ...(moved ? { ledgerChanged: true } : {}) };
}

/** A tap on Same one, an earlier payment, or Separate payment, under a text that may repeat an earlier one. */
async function answerSameAs(picked: { lateId: string; earlierId: string | null }, ctx: ActionContext, deps: StudioDeps, clientId?: string): Promise<StudioResult> {
  const question = deps.bank ? await transferQuestionFor(deps.bank, ctx.profile.profileId, picked.lateId, ctx.profile.timezone) : null;
  // What the person tapped, said back in their words.
  const said = question?.buttons.flat().find((button) => button.callbackData === sameAsChoice(picked.lateId, picked.earlierId) || picked.earlierId === ALONE && button.callbackData?.endsWith(`:${ALONE}`))?.text
    ?? (picked.earlierId ? "Same one" : "Separate payment");
  const bank = deps.bank, ownerId = ctx.profile.profileId;
  // One change under the same lock as incoming texts: a new text never lands halfway through, and a failure leaves nothing half done.
  const settle = () => bank ? answerLookalike(bank, ctx.store, ownerId, picked.lateId, picked.earlierId) : Promise.resolve({ text: "That question is closed. Nothing was changed.", changed: false });
  const answer = deps.bankLock ? await deps.bankLock(ownerId, settle) : await settle();
  if (deps.messages) {
    await deps.messages.append({ ownerId: ctx.profile.profileId, role: "user", body: said, channel: "web", clientId });
    await deps.messages.append({ ownerId: ctx.profile.profileId, role: "assistant", body: answer.text, channel: "web", clientId, intent: "bank:same-as", ledgerChanged: answer.changed });
  }
  const messages = clientId && deps.messages ? ordered(await deps.messages.listByClientId(ctx.profile.profileId, clientId)) : undefined;
  return { text: answer.text, messages, choices: [], ...(answer.changed ? { ledgerChanged: true } : {}) };
}

/**
 * A tap on "Bolt → Transport?": saves the payment under that category, which Bolt then keeps. "Another
 * category" lists their spending categories to pick from, each saving the same way.
 */
async function answerMerchant(picked: { actionId: string; category: string }, ctx: ActionContext, deps: StudioDeps, clientId?: string, ledgerChanged: () => boolean = () => false): Promise<StudioResult> {
  const pending = await ctx.store.getPendingAction(picked.actionId, ctx.profile.profileId);
  const payload = pending?.userId === ctx.profile.profileId && pending.actionType === "create_transaction" && pending.status === "pending"
    ? pendingPayloadSchema.safeParse((() => { try { return JSON.parse(pending.payloadJson) as unknown; } catch { return null; } })()) : null;
  const drafts = payload?.success && payload.data.type === "create_transaction" ? payload.data.transactions : null;
  // The answer is for the payment the card asked about; a card from before that was noted files every spend.
  const asked = payload?.success && payload.data.type === "create_transaction" ? payload.data.asked : undefined;
  const answers = (draft: NonNullable<typeof drafts>[number], index: number) => asked === undefined ? draft.transactionType === "expense" : index === asked;
  const custom = await readCategories(ctx.store, ctx.profile.profileId);
  const name = drafts?.find(answers)?.description ?? "That payment";
  let said: string, result: { text: string; receipts?: SaveReceipt[]; choices?: ChatChoice[][]; milestone?: MilestoneNote };
  if (!pending || !drafts) {
    said = picked.category === ANOTHER_CATEGORY ? "Another category" : picked.category;
    result = { text: "That question is closed. Nothing was saved from it." };
  } else if (picked.category === ANOTHER_CATEGORY) {
    said = "Another category";
    const options = categoryList("expense", custom).filter(countsAsSpending);
    const buttons = Array.from({ length: Math.ceil(options.length / 3) }, (_, row) => options.slice(row * 3, row * 3 + 3).map((category) => ({ text: category, callbackData: merchantChoice(pending.actionId, category) })));
    result = { text: `Which category does ${name} go under?`, choices: chatChoices(buttons) };
  } else {
    const category = normalizeCategory(picked.category, "expense", custom);
    said = category ?? picked.category;
    if (!category) result = { text: "Pick one of your spending categories. Nothing was saved yet." };
    else {
      ctx.progress?.("Saving that");
      const filed = drafts.map((draft, index) => (answers(draft, index) ? { ...draft, category } : draft));
      await ctx.store.updatePendingAction(pending.actionId, { payloadJson: JSON.stringify({ ...JSON.parse(pending.payloadJson), transactions: filed }) }, ctx.profile.profileId);
      result = await decidePending({ decision: "confirm", actionId: pending.actionId, chatId: String(STUDIO_CHAT_ID) }, ctx);
    }
  }
  if (deps.messages) {
    await deps.messages.append({ ownerId: ctx.profile.profileId, role: "user", body: said, channel: "web", clientId });
    await deps.messages.append({ ownerId: ctx.profile.profileId, role: "assistant", body: result.text, channel: "web", clientId, intent: "create_transaction", ledgerChanged: ledgerChanged(), receipts: result.receipts });
  }
  const milestone = await milestoneCard(deps, ctx, result.milestone);
  const messages = clientId && deps.messages ? [...ordered(await deps.messages.listByClientId(ctx.profile.profileId, clientId)), ...milestone] : undefined;
  return { text: result.text, messages, choices: result.choices ?? [] };
}

/** A failed submission keeps the target stored with its first user message. */
async function bindPaymentReply(deps: StudioDeps, ownerId: string, clientId: string | undefined, requested: ChatMessageRecord["paymentNotice"] | null | undefined): Promise<ChatMessageRecord["paymentNotice"] | null> {
  const saved = clientId && deps.messages ? (await deps.messages.listByClientId(ownerId, clientId)).find((item) => item.role === "user") : undefined;
  const replyToPayment = saved ? saved.paymentNotice ?? null : requested;
  return (await paymentNoticeFocus(deps.messages, ownerId, { channel: "web", excludeClientId: clientId, replyToPayment })) ?? null;
}

/** Answer buttons for the payment still being asked about, when the chat ends on that question. */
export async function openChoices(profile: UserProfile, deps: StudioDeps, last: ChatMessageRecord | undefined): Promise<ChatChoice[][]> {
  // "Bolt → Transport?" keeps its Another category tap while its card is open.
  if (last?.role === "assistant" && asksMerchant(last.body)) {
    const open = await openConfirmationFor(deps.store, profile.profileId, last, deps.now());
    return open ? chatChoices(anotherCategoryButtons(open)) : [];
  }
  const ingest = ingestFor(deps, deps.now());
  if (!ingest || last?.role !== "assistant") return [];
  if (last.paymentNotice || isPaymentNoticeIntent(last.intent)) {
    if (last.paymentNotice && !last.paymentNotice.requiresPurpose && asksSameAs(last.body) && deps.bank) {
      const question = await transferQuestionFor(deps.bank, profile.profileId, last.paymentNotice.bankMessageId, profile.timezone);
      return question ? chatChoices(question.buttons) : [];
    }
    if (!last.paymentNotice?.requiresPurpose) return [];
    return chatChoices((await currentQuestion(ingest, profile, { currentMessageId: last.paymentNotice.bankMessageId }))?.buttons);
  }
  if (!last.intent?.startsWith("bank:")) return [];
  return chatChoices((await currentQuestion(ingest, profile))?.buttons);
}

/** How many waiting automation cards in the loaded conversation get their own buttons. */
const WAITING_CARDS = 20;

/**
 * Each automation card still waiting for a reason gets its own buttons, keyed
 * by its text's id, so several texts can be answered in any order.
 */
export async function waitingNoticeChoices(profile: UserProfile, deps: StudioDeps, history: readonly ChatMessageRecord[]): Promise<Map<string, ChatChoice[][]>> {
  const waiting = [...new Set(history.flatMap((message) =>
    message.role === "assistant" && message.notice && !message.notice.pending && message.paymentNotice?.requiresPurpose ? [message.paymentNotice.bankMessageId] : []))].slice(-WAITING_CARDS);
  const ingest = waiting.length ? ingestFor(deps, deps.now()) : null;
  if (!ingest) return new Map();
  const asked = await Promise.all(waiting.map(async (id) => [id, chatChoices((await currentQuestion(ingest, profile, { currentMessageId: id }))?.buttons)] as const));
  return new Map(asked.filter(([, choices]) => choices.length));
}

const STALE_CARD = "That question was replaced by a newer one, so nothing was saved from it.";

/** True when a newer card was shown after this one. Ordinary replies in between leave it open. */
async function replacedCard(actionId: string, ctx: ActionContext): Promise<boolean> {
  const pending = await ctx.store.getPendingAction(actionId, ctx.profile.profileId);
  return pending ? replacedByNewerCard(pending, await ctx.store.listPendingActions(ctx.profile.profileId)) : false;
}

/** The Milestones card under Alfred's answer, after a confirmed log earns today. */
async function milestoneCard(deps: StudioDeps, ctx: ActionContext, note: MilestoneNote | undefined): Promise<ChatMessageRecord[]> {
  if (!note || !deps.messages) return [];
  return [await postMilestone(deps.messages, ctx.profile.profileId, zonedYmd(ctx.now, ctx.profile.timezone), note)];
}

async function answerDecision(
  input: { decision: "confirm" | "cancel"; actionId: string },
  ctx: ActionContext,
  deps: StudioDeps,
  clientId?: string,
  ledgerChanged: () => boolean = () => false,
): Promise<StudioResult> {
  ctx.progress?.(input.decision === "confirm" ? "Saving that" : "Cancelling that");
  // A card stays open while the conversation goes on, until a newer card takes its place. A tap on a
  // replaced one, even if the screen still shows its buttons, is cancelled instead.
  const stale = input.decision === "confirm" && await replacedCard(input.actionId, ctx);
  // Their answer reads as the button they tapped: "No, it's coming up" on a card about a day still to come.
  const card = await ctx.store.getPendingAction(input.actionId, ctx.profile.profileId);
  const answers = card?.actionType === "before_log" ? OPEN_CARD_ANSWERS : card?.payloadJson.includes(`"ahead":true`) ? AHEAD_ANSWERS : PLAIN_ANSWERS;
  const result = stale
    ? { ...(await decidePending({ decision: "cancel", actionId: input.actionId, chatId: String(STUDIO_CHAT_ID) }, ctx)), text: STALE_CARD }
    : await decidePending({ ...input, chatId: String(STUDIO_CHAT_ID) }, ctx);
  if (deps.messages) {
    await deps.messages.append({
      ownerId: ctx.profile.profileId,
      role: "user",
      body: answers[input.decision],
      channel: "web",
      clientId,
    });
    await deps.messages.append({
      ownerId: ctx.profile.profileId,
      role: "assistant",
      body: result.text,
      channel: "web",
      clientId,
      // The answer to "Save it or drop it?" shows the new log's card, which a typed yes can answer too.
      intent: result.actionId ? "create_transaction" : undefined,
      ledgerChanged: ledgerChanged(),
      receipts: result.receipts,
    });
  }
  const { buttons, milestone, ...settled } = result;
  const earned = await milestoneCard(deps, ctx, milestone);
  const messages =
    clientId && deps.messages ? [...ordered(await deps.messages.listByClientId(ctx.profile.profileId, clientId)), ...earned] : undefined;
  return { ...settled, messages, ...(buttons ? { choices: chatChoices(buttons) } : {}) };
}

export function createStudioDeps(settings: StudioSettings): StudioDeps {
  let sequence = 0;
  return {
    bills: createSupabaseBillStore(settings.supabase),
    accountManagement: createSupabaseAccountManagementStore(settings.supabase),
    preferences: createSupabasePreferenceManagementStore(settings.supabase),
    settings,
    store: createSupabaseFinanceStore(settings.supabase),
    interpret: (request) => interpretMessage(settings.ai, request, fetch, meteredCompletion(modelMeter(settings.supabase, request.ownerId ?? null, "chat"))),
    now: () => new Date(),
    createId: newTransactionId,
    createActionId: newActionId,
    nextUpdateId: () => {
      sequence = (sequence + 1) % 1000;
      return Date.now() * 1000 + sequence;
    },
    messages: createSupabaseMessageLog(settings.supabase),
    checkIn: (ownerId, timezone, now, source) => stampToday(settings.supabase, ownerId, timezone, now, source),
    voice: createVoice(settings.ai, fetch, settings.supabase),
    bank: bankTextsOn() ? createSupabaseBankStore(settings.supabase) : null,
    loans: createSupabaseLoanStore(settings.supabase),
    people: createSupabasePeopleStore(settings.supabase),
    notebook: createSupabaseNotebookStore(settings.supabase),
    learning: createSupabaseLearningLog(settings.supabase),
    accountRuleCommands: createAccountRuleBotDeps(settings.supabase),
    transferConversations: bankTextsOn() ? createTransferConversationDeps(settings.supabase) : null,
    paymentResolutions: bankTextsOn() ? createPaymentResolutionDeps(settings.supabase) : null,
    bankLock: bankTextsOn() ? (ownerId, work) => withBankIngestTransaction(settings.supabase, ownerId, work) : null,
    redrawNotices: bankTextsOn() ? (ownerId, bankIds) => redrawNotices(settings.supabase, ownerId, bankIds) : null,
    sorting: bankTextsOn() ? createSupabaseSorter(settings.supabase) : null,
  };
}
