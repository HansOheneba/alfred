import { clientTurnUpdateId, isClientMessageId, type ChatMessageRecord } from "@/lib/accounts/messages";
import type { MilestoneNote } from "@/lib/milestones/progress";
import { executeConfirmed, handleAction, settleBeforeLog, type ActionContext, type SaveReceipt } from "@/lib/finance/action-router";
import type { ConversationContext } from "@/lib/finance/conversation";
import { AHEAD_NOT_SAVED } from "@/lib/finance/said-day";
import { offeredActions, pendingPayloadSchema, type FinanceAction } from "@/lib/finance/schemas";
import { replacedByNewerCard } from "@/lib/finance/replaced-cards";
import type { FinanceStore } from "@/lib/finance/store";
import { remember } from "@/lib/learning/log";
import type { InlineButton } from "@/lib/telegram/client";

/**
 * How a confirmation settled, with a receipt for each payment it wrote. `actionId` is a new card the
 * answer led to (the new log's card after "Save it or drop it?"), shown on the same reply.
 */
export type Settled = { text: string; context?: ConversationContext; receipts?: SaveReceipt[]; actionId?: string; buttons?: InlineButton[][]; milestone?: MilestoneNote };

export type Decision = "confirm" | "cancel";

const CONFIRM = /^(?:y|yes|yeah|yep|yup|ok|okay|sure|confirm|confirmed|go ahead|do it|save|save it|correct|yes,? last year)$/;
const CANCEL = /^(?:n|no|nope|nah|cancel|stop|don't|dont|never ?mind|drop|drop it|no,? it's coming up)$/;

/** A short typed reply that answers an open confirmation, or null for anything else. */
export function typedDecision(text: string): Decision | null {
  const value = text.toLowerCase().replace(/['’]/g, "'").replace(/[\s!.]+$/g, "").trim();
  if (CONFIRM.test(value)) return "confirm";
  if (CANCEL.test(value)) return "cancel";
  return null;
}

/** The newest unexpired confirmation this user still has open, from any channel. */
export async function latestOpenPending(store: FinanceStore, userId: string, now: Date) {
  const open = (await store.listPendingActions(userId)).filter(
    (action) => action.status === "pending" && action.actionType !== "account_rule_command" && Date.parse(action.expiresAt) > now.getTime(),
  );
  return open.sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null;
}

/**
 * Settles one confirmation. `chatId` limits it to the chat that showed the
 * buttons; pass null for a typed reply, which only needs the same owner.
 */
export async function decidePending(
  input: { decision: Decision; actionId: string; chatId: string | null },
  ctx: ActionContext,
): Promise<Settled> {
  const pending = await ctx.store.getPendingAction(input.actionId, ctx.profile.profileId);
  if (!pending || pending.userId !== ctx.profile.profileId || (input.chatId !== null && pending.chatId !== input.chatId)) {
    return { text: "That confirmation isn't for this chat." };
  }
  if (pending.actionType === "account_rule_command") return { text: `Account rules require their explicit command. Use /rule confirm ${pending.actionId} or /rule cancel ${pending.actionId} in the original chat.` };
  if (Date.parse(pending.expiresAt) <= ctx.now.getTime() && pending.status === "pending") {
    await ctx.store.updatePendingAction(pending.actionId, { status: "expired" }, ctx.profile.profileId);
    return { text: "That confirmation expired. Send the request again. Nothing was changed." };
  }
  if (pending.status === "completed") return { text: "That was already confirmed." };
  if (pending.status === "cancelled" || pending.status === "expired") {
    return { text: "That confirmation is closed. Nothing was changed." };
  }
  let raw: unknown = null;
  try {
    raw = JSON.parse(pending.payloadJson) as unknown;
  } catch {
    raw = null;
  }
  // Saying yes or no to Alfred's reading of a payment is what it learns from.
  if (pending.actionType === "label_payments") {
    const items = (raw as { items?: { bankMessageId?: string }[] } | null)?.items ?? [];
    await remember(ctx.learning, (log) => log.correction({ ownerId: ctx.profile.profileId, bankMessageId: items[0]?.bankMessageId ?? null,
      kind: input.decision === "confirm" ? "yes" : "reject", userText: null, proposed: items, final: input.decision === "confirm" ? items : null }));
  }
  // "Save it or drop it?" about an open log card: either answer goes on to the new log's card.
  if (pending.actionType === "before_log") {
    const asked = pendingPayloadSchema.safeParse(raw);
    if (!asked.success || asked.data.type !== "before_log") {
      await ctx.store.updatePendingAction(pending.actionId, { status: "cancelled" }, ctx.profile.profileId);
      return { text: "That question is no longer valid. Nothing was changed." };
    }
    await ctx.store.updatePendingAction(pending.actionId, { status: "processing" }, ctx.profile.profileId);
    try {
      const settled = await settleBeforeLog(asked.data, input.decision, ctx);
      await ctx.store.updatePendingAction(pending.actionId, { status: input.decision === "confirm" ? "completed" : "cancelled" }, ctx.profile.profileId);
      return settled;
    } catch (error) {
      await ctx.store.updatePendingAction(pending.actionId, { status: "pending" }, ctx.profile.profileId).catch(() => undefined);
      throw error;
    }
  }
  if (input.decision === "cancel") {
    await ctx.store.updatePendingAction(pending.actionId, { status: "cancelled" }, ctx.profile.profileId);
    return { text: (raw as { ahead?: unknown } | null)?.ahead === true ? AHEAD_NOT_SAVED : "Cancelled. Nothing was changed." };
  }
  const payload = pendingPayloadSchema.safeParse(raw);
  if (!payload.success || payload.data.type !== pending.actionType) {
    await ctx.store.updatePendingAction(pending.actionId, { status: "cancelled" }, ctx.profile.profileId);
    return { text: "That confirmation is no longer valid. Nothing was changed." };
  }
  await ctx.store.updatePendingAction(pending.actionId, { status: "processing" }, ctx.profile.profileId);
  try {
    if (payload.data.type === "offer") {
      const done = await doOffer(offeredActions(payload.data.actions), ctx, String(pending.chatId));
      await ctx.store.updatePendingAction(pending.actionId, { status: "completed" }, ctx.profile.profileId);
      return done;
    }
    const confirmed = await executeConfirmed(payload.data, ctx);
    await ctx.store.updatePendingAction(pending.actionId, { status: "completed" }, ctx.profile.profileId);
    // A log they told Alfred and just confirmed earns today for Milestones. Bank payments don't.
    const milestone = payload.data.type === "create_transaction" && confirmed.receipts?.length ? await ctx.checkIn?.("log").catch(() => null) : null;
    return { text: confirmed.text, context: confirmed.context, ...(confirmed.receipts?.length ? { receipts: confirmed.receipts } : {}), ...(milestone ? { milestone } : {}) };
  } catch (error) {
    // A failed save mustn't leave the confirmation stuck half-done, where a second
    // Yes finds nothing. One write that failed saved nothing, so its Yes can be
    // tried again. An offer's own confirmation is the one left open instead, and
    // filing several payments may have saved some, so those are closed.
    const retry = payload.data.type !== "offer" && payload.data.type !== "label_payments";
    await ctx.store.updatePendingAction(pending.actionId, { status: retry ? "pending" : "cancelled" }, ctx.profile.profileId).catch(() => undefined);
    throw error;
  }
}

/**
 * The confirmations Alfred's messages showed and nobody answered, by message
 * clientId, so a chat that reloads keeps every Yes and No, not just the last
 * one. A card that ran out or was replaced maps to null: nothing was saved. Only a
 * confirmation from that same turn counts.
 */
export async function openConfirmations(store: FinanceStore, ownerId: string, messages: Pick<ChatMessageRecord, "role" | "clientId">[], now: Date): Promise<Map<string, string | null>> {
  const origins = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant" || !message.clientId || !isClientMessageId(message.clientId)) continue;
    origins.set(String(clientTurnUpdateId(message.clientId)), message.clientId);
  }
  const found = new Map<string, string | null>();
  if (origins.size === 0) return found;
  const all = await store.listPendingActions(ownerId);
  for (const pending of all) {
    if (pending.userId !== ownerId || (pending.status !== "pending" && pending.status !== "expired") || pending.actionType === "account_rule_command") continue;
    let origin: unknown;
    try { origin = (JSON.parse(pending.payloadJson) as { originUpdateId?: unknown }).originUpdateId; } catch { continue; }
    const clientId = typeof origin === "string" ? origins.get(origin) : undefined;
    if (!clientId || found.get(clientId)) continue;
    found.set(clientId, pending.status === "pending" && Date.parse(pending.expiresAt) > now.getTime() && !replacedByNewerCard(pending, all) ? pending.actionId : null);
  }
  return found;
}

/** The confirmation one message showed, while it's still open. */
export async function openConfirmationFor(store: FinanceStore, ownerId: string, message: Pick<ChatMessageRecord, "role" | "clientId"> | undefined, now: Date): Promise<string | null> {
  if (!message?.clientId) return null;
  return (await openConfirmations(store, ownerId, [message], now)).get(message.clientId) ?? null;
}

/**
 * Does what a question offered, now that the person said yes to it. The yes
 * covers the action's own confirmation, so it isn't asked a second time.
 */
async function doOffer(actions: FinanceAction[], ctx: ActionContext, chatId: string): Promise<Settled> {
  if (actions.length === 0) return { text: "That offer is no longer valid. Nothing was changed." };
  const lines: string[] = [];
  const receipts: SaveReceipt[] = [];
  let context: ConversationContext | undefined;
  for (const action of actions) {
    const delivery = await handleAction(action.type === "create_transaction" ? { ...action, explicit: true } : action, ctx);
    if (delivery.kind === "confirm") {
      const settled = await decidePending({ decision: "confirm", actionId: delivery.actionId, chatId }, ctx);
      lines.push(settled.text);
      receipts.push(...(settled.receipts ?? []));
      context = settled.context ?? context;
    } else {
      lines.push(delivery.text);
      receipts.push(...(delivery.receipts ?? []));
      context = delivery.context ?? context;
    }
  }
  return { text: lines.join("\n\n"), context, ...(receipts.length ? { receipts } : {}) };
}

/** Answers a typed yes or no when a confirmation is open; otherwise returns null. */
export async function answerTypedDecision(
  text: string,
  ctx: ActionContext,
): Promise<Settled | null> {
  const decision = typedDecision(text);
  if (!decision) return null;
  const open = await latestOpenPending(ctx.store, ctx.profile.profileId, ctx.now);
  if (!open) return null;
  return decidePending({ decision, actionId: open.actionId, chatId: null }, ctx);
}
