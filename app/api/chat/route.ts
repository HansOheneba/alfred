import { asksSameAs } from "@/lib/bank/lookalikes";
import { logOvernightTexts, releaseHeldTexts } from "@/lib/bank/service";
import { recoverPaymentActivityMentions, settlePendingNotices } from "@/lib/bank/notices";
import { createNotificationStore } from "@/lib/notifications/store";
import { after, connection } from "next/server";

import { chatChoiceSchema, chatDecisionSchema, chatTextSchema } from "@/lib/accounts/chat-request";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { isPaymentNoticeIntent, type ChatMessageRecord } from "@/lib/accounts/messages";
import { openAccount } from "@/lib/accounts/settings-store";
import { NOT_INVITED } from "@/lib/auth/invites";
import { LIMITS } from "@/lib/config";
import { getStudioSettings } from "@/lib/env";
import { openConfirmations } from "@/lib/finance/pending";
import type { Progress } from "@/lib/conversation/steps";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { logError } from "@/lib/log";
import { nudgeSetupIfQuiet } from "@/lib/onboarding/chat-setup";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { asksMerchant } from "@/lib/finance/merchants";
import { createStudioDeps, handleProfileTurn, openChoices, waitingNoticeChoices } from "@/lib/studio/handle";
import type { ChatChoice } from "@/lib/accounts/chat-choices";
import type { UserProfile } from "@/lib/config";
import { getAuthUser } from "@/lib/supabase/session";
import { userFacingError } from "@/lib/telegram/messages";
import { includePaymentChatEntry, loadPaymentChatEntry } from "@/app/chat/payment-entry";
import { chatReadDeadline } from "@/app/chat/read-deadline";
import { paymentLinkId } from "@/app/chat/payment-link";
import { deliverOwnerMessageNotifications } from "@/lib/notifications/messages";
import { pushConfiguration } from "@/lib/notifications/push";
import { openBudgetOffers, postBudgetOffersSafely } from "@/lib/web/chat-budget-offers";
import { goneReceiptPayments, settledReceipts } from "@/lib/web/chat-receipts";
import { openAnnouncements } from "@/lib/announcements/store";
import type { AnnouncementId } from "@/lib/announcements/catalog";

export const maxDuration = 60;

function present(message: ChatMessageRecord, actionId: string | null = null, cardExpired = false, offersOpen: ReadonlySet<string> = new Set(), gone: ReadonlySet<string> = new Set(), announcementsOpen: ReadonlySet<AnnouncementId> = new Set()) {
  return {
    ...(actionId ? { actionId } : {}),
    ...(cardExpired ? { cardExpired } : {}),
    id: message.id,
    role: message.role,
    text: message.body,
    channel: message.channel,
    createdAt: message.createdAt,
    clientId: message.clientId,
    chart: message.chart ?? null,
    ledgerChanged: message.ledgerChanged,
    paymentNotice:message.paymentNotice,
    newTopic:message.newTopic,
    ...settledReceipts(message.receipts, gone),
    ...(message.image ? { image: true } : {}),
    ...(message.budgetOffer ? { budgetOffer: { ...message.budgetOffer, open: offersOpen.has(message.id) } } : {}),
    ...(message.checkinAsk ? { checkinAsk: message.checkinAsk } : {}),
    ...(message.weekly ? { weekly: message.weekly } : {}),
    ...(message.announcement ? { announcement: { id: message.announcement, open: announcementsOpen.has(message.announcement) } } : {}),
    ...(message.milestone ? { milestone: message.milestone } : {}),
    ...(message.teamAnnouncement ? { teamAnnouncement: message.teamAnnouncement } : {}),
    ...(message.setupGuide ? { setupGuide: message.setupGuide } : {}),
    ...(message.moved ? { moved: message.moved } : {}),
    ...(message.notice ? { notice: message.notice } : {}),
  };
}

/** Yes and No for every unanswered card survive a reload; failing to look them up never blocks the history. */
async function openActions(settings: Parameters<typeof createSupabaseFinanceStore>[0], ownerId: string, history: ChatMessageRecord[]): Promise<Map<string, string | null>> {
  return chatReadDeadline(openConfirmations(createSupabaseFinanceStore(settings), ownerId, history, new Date()), 2500).catch((error) => (logError("web_chat_open_action", error), new Map<string, string | null>()));
}

/** A saved line whose payment was undone or removed since says so; failing to look never blocks the history. */
async function goneReceipts(settings: Parameters<typeof goneReceiptPayments>[0], ownerId: string, history: ChatMessageRecord[]): Promise<Set<string>> {
  return chatReadDeadline(goneReceiptPayments(settings, ownerId, history), 2500).catch((error) => (logError("web_chat_receipts", error), new Set<string>()));
}

function presentAll(history: ChatMessageRecord[], cards: Map<string, string | null>, offersOpen: ReadonlySet<string> = new Set(), gone: ReadonlySet<string> = new Set(), announcementsOpen: ReadonlySet<AnnouncementId> = new Set(), noticeChoices: ReadonlyMap<string, ChatChoice[][]> = new Map()) {
  return history.map((message) => {
    const card = message.role === "assistant" && message.clientId ? cards.get(message.clientId) : undefined;
    const choices = message.notice && message.paymentNotice ? noticeChoices.get(message.paymentNotice.bankMessageId) : undefined;
    return { ...present(message, card ?? null, card === null, offersOpen, gone, announcementsOpen), ...(choices ? { choices } : {}) };
  });
}

/** Every automation card still waiting for a reason, with its own buttons; failing to look never blocks the history. */
async function waitingCards(settings: ReturnType<typeof getStudioSettings>, profile: UserProfile | null, history: ChatMessageRecord[]): Promise<Map<string, ChatChoice[][]>> {
  if (!profile) return new Map();
  return chatReadDeadline(waitingNoticeChoices(profile, createStudioDeps(settings), history), 2500).catch((error) => (logError("web_chat_notice_choices", error), new Map<string, ChatChoice[][]>()));
}

/** Which "Something new" messages still take an answer; failing to look closes them rather than blocking the history. */
async function announcementsStillOpen(settings: Parameters<typeof openAnnouncements>[0], ownerId: string, history: ChatMessageRecord[]): Promise<Set<AnnouncementId>> {
  if (!history.some((message) => message.announcement)) return new Set();
  return chatReadDeadline(openAnnouncements(settings, ownerId), 2500).catch((error) => (logError("web_chat_announcements", error), new Set<AnnouncementId>()));
}

/** Match openChoices' message gate before asking the browser for another authenticated read. */
function needsAnswerChoices(last: ChatMessageRecord | undefined): boolean {
  if (last?.role !== "assistant") return false;
  if (asksMerchant(last.body)) return true;
  if (last.paymentNotice || isPaymentNoticeIntent(last.intent)) return last.paymentNotice?.requiresPurpose === true || Boolean(last.paymentNotice) && asksSameAs(last.body);
  return last.intent?.startsWith("bank:") === true;
}

export async function GET(request?: Request): Promise<Response> {
  await connection();
  const headers = { "cache-control": "private, no-store" };
  let user;
  try { user = await chatReadDeadline(getAuthUser(), 8000); }
  catch { return Response.json({ ok: false, text: "Alfred couldn't check your sign-in. Please try again." }, { status: 503, headers }); }
  if (!user) return Response.json({ ok: false, text: "Sign in to talk to Alfred." }, { status: 401, headers });
  try {
    const settings = getStudioSettings();
    if ((await chatReadDeadline(openAccount(settings.supabase, user), 8000)) === "not_invited") {
      return Response.json({ ok: false, text: NOT_INVITED }, { status: 403, headers });
    }
    const requestedPayment = request ? new URL(request.url).searchParams.getAll("payment") : [];
    const part = request ? new URL(request.url).searchParams.get("part") : null;
    if (part && !["payment", "history", "choices"].includes(part)) return Response.json({ ok: false, text: "That conversation request isn't supported." }, { status: 400, headers });
    const paymentId = requestedPayment.length === 1 ? paymentLinkId(requestedPayment[0]) : null;
    if (part === "payment") {
      const paymentEntry = paymentId
        ? await chatReadDeadline(loadPaymentChatEntry(settings.supabase, user.id, paymentId), 8000)
        : { state: "unavailable" as const };
      return Response.json({ ok: true, ownerId: user.id, messages: paymentEntry.state === "ready" ? [present(paymentEntry.message)] : [], paymentEntry, part }, { headers });
    }
    if (part === "history") {
      // This is the read the web app opens chat with, so a budget suggestion that's just been earned is posted
      // here. It's worked out alongside the read; only when one was posted is the history read again to include
      // it. Not being able to work one out never keeps the conversation from loading.
      const log = createSupabaseMessageLog(settings.supabase);
      const earned = (async () => {
        const owner = await chatReadDeadline(createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id), 3000).catch(() => null);
        // A text held for its other side whose wait is over shows now, settled, rather than waiting for the next text.
        // So is a text still waiting from before midnight, logged as Alfred's best guess.
        const released = owner ? await chatReadDeadline(releaseHeldTexts(settings.supabase, owner).then(async (count) => (count ? await recoverPaymentActivityMentions(settings.supabase, owner.profileId) + await settlePendingNotices(settings.supabase, owner.profileId, (id) => createNotificationStore(settings.supabase).enqueuePaymentAsk(owner.profileId, id)) : 0) + await logOvernightTexts(settings.supabase, owner)), 4000).catch(() => 0) : 0;
        const posted = (owner ? await chatReadDeadline(postBudgetOffersSafely(owner, settings, log), 3000).catch(() => 0) : 0) + released;
        return { owner, posted };
      })();
      const [first, { owner, posted }] = await Promise.all([chatReadDeadline(log.listRecent(user.id, 80), 8000), earned]);
      const nudged = await chatReadDeadline(nudgeSetupIfQuiet(log, user.id, first, new Date()), 3000).catch(() => false);
      const history = posted > 0 || nudged ? await chatReadDeadline(log.listRecent(user.id, 80), 8000) : first;
      const [open, gone, announcements, waiting] = await Promise.all([openActions(settings.supabase, user.id, history), goneReceipts(settings.supabase, user.id, history), announcementsStillOpen(settings.supabase, user.id, history), waitingCards(settings, owner, history)]);
      const offers = owner && history.some((message) => message.budgetOffer)
        ? await chatReadDeadline(openBudgetOffers(owner, settings, history), 2500).catch((error) => (logError("web_chat_offers", error), new Set<string>()))
        : new Set<string>();
      return Response.json({ ok: true, ownerId: user.id, messages: presentAll(history, open, offers, gone, announcements, waiting), choicesNeeded: needsAnswerChoices(history.at(-1)), part }, { headers });
    }
    if (part === "choices") {
      // No 80-message history or accounting hydration is needed to offer the
      // selected source's current buttons. A late read cannot file anything.
      const [entry, recent, profile] = await chatReadDeadline(Promise.all([
        requestedPayment.length && paymentId ? loadPaymentChatEntry(settings.supabase, user.id, paymentId, { loadTransfer: async () => null }) : Promise.resolve(null),
        requestedPayment.length ? Promise.resolve([] as ChatMessageRecord[]) : createSupabaseMessageLog(settings.supabase).listRecent(user.id, 1),
        createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id),
      ]), 8000);
      const selected = requestedPayment.length ? entry?.state === "ready" ? entry.message : undefined : recent.at(-1);
      let choicesUnavailable = false;
      const choices = profile && selected
        ? await chatReadDeadline(openChoices(profile, createStudioDeps(settings), selected), 2500).catch(() => { choicesUnavailable = true; return []; })
        : [];
      return Response.json({ ok: true, ownerId: user.id, messages: [], choices, choicesUnavailable, part, ...(requestedPayment.length ? { choiceTarget: paymentId, sourceVersion: entry?.state === "ready" ? entry.sourceVersion : null } : {}) }, { headers });
    }
    const profile = await chatReadDeadline(createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id), 8000);
    // A limit offer that's just been earned goes into the conversation before it's read, once per category.
    if (profile && !requestedPayment.length) await chatReadDeadline(postBudgetOffersSafely(profile, settings, createSupabaseMessageLog(settings.supabase)), 3000).catch(() => undefined);
    const log = createSupabaseMessageLog(settings.supabase);
    const readRecent = async () => {
      const first = await chatReadDeadline(log.listRecent(user.id, 80), 8000);
      const nudged = !requestedPayment.length && await chatReadDeadline(nudgeSetupIfQuiet(log, user.id, first, new Date()), 3000).catch(() => false);
      return nudged ? chatReadDeadline(log.listRecent(user.id, 80), 8000) : first;
    };
    const [recent, paymentEntry] = await Promise.all([
      readRecent(),
      requestedPayment.length ? chatReadDeadline(loadPaymentChatEntry(settings.supabase, user.id, requestedPayment.length === 1 ? requestedPayment[0] : requestedPayment), 8000)
        .catch((error) => { logError("web_chat_payment_entry", error); return { state: "unavailable" } as const; }) : Promise.resolve(null),
    ]);
    const history = includePaymentChatEntry(recent, paymentEntry);
    // Buttons are a convenience: the history still loads if they can't be worked out.
    const choices = profile
      ? await chatReadDeadline(openChoices(profile, createStudioDeps(settings), paymentEntry?.state === "ready" ? paymentEntry.message : requestedPayment.length ? undefined : history.at(-1)), 2500).catch((error) => (logError("web_chat_choices", error), []))
      : [];
    const [open, gone, announcements, waiting] = await Promise.all([openActions(settings.supabase, user.id, history), goneReceipts(settings.supabase, user.id, history), announcementsStillOpen(settings.supabase, user.id, history), waitingCards(settings, profile, history)]);
    const offers = profile ? await chatReadDeadline(openBudgetOffers(profile, settings, history), 2500).catch((error) => (logError("web_chat_offers", error), new Set<string>())) : new Set<string>();
    return Response.json({ ok: true, ownerId: user.id, messages: presentAll(history, open, offers, gone, announcements, waiting), choices, ...(requestedPayment.length ? { paymentEntry } : {}) }, { headers });
  } catch (error) {
    logError("web_chat_history", error);
    return Response.json({ ok: false, text: userFacingError(error) }, { status: 500, headers });
  }
}

/** Asked for by the web chat: each step as a line while Alfred works, then the reply. */
const STEP_STREAM = "application/x-ndjson";

/**
 * A chat turn. With `Accept: application/x-ndjson` the reply streams: one
 * {"type":"step"} line per thing Alfred starts doing, then one
 * {"type":"result"} line with the same status and body as the plain reply.
 * The reply itself is only sent once it's been worked out and checked.
 */
export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get("accept")?.includes(STEP_STREAM)) return answer(request, null);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => {
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { /* the reader went away; the turn still finishes and is saved */ }
      };
      try {
        const response = await answer(request, (step) => send({ type: "step", text: step }));
        send({ type: "result", status: response.status, body: await response.json() });
      } catch (error) {
        logError("web_chat_stream", error);
        send({ type: "result", status: 500, body: { ok: false, text: userFacingError(error) } });
      }
      try { controller.close(); } catch { /* already closed by the reader */ }
    },
  });
  return new Response(stream, { headers: { "content-type": `${STEP_STREAM}; charset=utf-8`, "cache-control": "private, no-store, no-transform", "x-accel-buffering": "no" } });
}

async function answer(request: Request, progress: Progress | null): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return Response.json({ ok: false, text: "Sign in to talk to Alfred." }, { status: 401 });

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > LIMITS.maxBodyBytes) {
    return Response.json({ ok: false, text: "That message is too long." }, { status: 413 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ ok: false, text: "Send a text message." }, { status: 400 });
  }

  if (json && typeof json === "object" && !Array.isArray(json) && Object.hasOwn(json, "expectedOwnerId")) {
    const input = json as Record<string, unknown>, expectedOwnerId = paymentLinkId(input.expectedOwnerId);
    if (!expectedOwnerId) return Response.json({ ok: false, text: "Reload this page to check your session." }, { status: 400 });
    if (expectedOwnerId !== user.id.toLowerCase()) return Response.json({ ok: false, sessionChanged: true, text: "Your session changed. Reload this page to continue." }, { status: 409 });
    // The owner assertion is only a fence, never an authority. Existing strict
    // action schemas still validate the actual user instruction below.
    const instruction = { ...input };
    delete instruction.expectedOwnerId;
    json = instruction;
  }

  const text = chatTextSchema.safeParse(json);
  const decision = chatDecisionSchema.safeParse(json);
  const choice = chatChoiceSchema.safeParse(json);
  if (!text.success && !decision.success && !choice.success) {
    return Response.json({ ok: false, text: "Send a text message." }, { status: 400 });
  }

  try {
    const settings = getStudioSettings();
    const allowed = await new DbRateLimiter(settings.supabase, LIMITS.rateLimit, LIMITS.rateWindowMs).allow(
      user.id,
      Date.now(),
    );
    if (!allowed) {
      return Response.json({ ok: false, text: "Too many messages. Wait a minute and try again." }, { status: 429 });
    }
    if ((await openAccount(settings.supabase, user)) === "not_invited") {
      return Response.json({ ok: false, text: NOT_INVITED }, { status: 403 });
    }
    const profile = await createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id);
    if (!profile) return Response.json({ ok: false, text: "Your profile is not ready yet." }, { status: 500 });
    const turn = text.success
      ? { text: text.data.text, clientId: text.data.clientId, replyToPayment:text.data.replyToPayment, newTopic:text.data.newTopic, ...(text.data.remember ? { remember: text.data.remember } : {}) }
      : decision.success
        ? { decision: decision.data.decision, actionId: decision.data.actionId, clientId: decision.data.clientId }
        : choice.success
          ? { choice: choice.data.choice, clientId: choice.data.clientId, replyToPayment: choice.data.replyToPayment, ...(choice.data.remember ? { remember: choice.data.remember } : {}) }
          : null;
    if (!turn) return Response.json({ ok: false, text: "Send a text message." }, { status: 400 });
    // A usual spend tapped on the check-in or its notification always gets a Confirm card.
    // The device the message came from: setting up automated logging depends on it.
    const deps = createStudioDeps({ ...settings, ...(text.success && text.data.ask ? { confirmTransactions: "always" as const } : {}), userAgent: request.headers.get("user-agent") });
    const result = await handleProfileTurn(profile, turn, progress ? { ...deps, progress } : deps);
    if (result.pending) {
      return Response.json({ ok: false, text: result.text, messages: (result.messages ?? []).map((message) => present(message)) }, { status: 409 });
    }
    // A committed reply does not wait for device delivery. The authenticated
    // scheduler recovers registration failures and serverless interruptions.
    if (process.env.ALFRED_PUSH_DELIVERY_ENABLED === "true" && pushConfiguration().ready) {
      try { after(async () => { await deliverOwnerMessageNotifications(settings.supabase, user.id).catch(() => { logError("chat_message_notification", new Error("Message notification recovery could not complete.")); }); }); }
      catch { logError("chat_message_notification_schedule", new Error("Message notification recovery was deferred.")); }
    }
    return Response.json({
      ok: true,
      text: result.text,
      actionId: result.actionId ?? null,
      messages: (result.messages ?? []).map((message) => present(message)),
      choices: result.choices ?? [],
      ledgerChanged: result.ledgerChanged ?? true,
      ...(result.settledActionId ? { settledActionId: result.settledActionId } : {}),
    });
  } catch (error) {
    logError("web_chat", error);
    return Response.json({ ok: false, text: userFacingError(error) }, { status: 500 });
  }
}
