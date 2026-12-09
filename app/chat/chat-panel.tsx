"use client";

import Link from "next/link";
import { buttonClassName } from "@/app/components/button-styles";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { dismissOffer, setOfferedBudget } from "@/app/components/tracked-card";

import { followUpsFor, type Suggestion } from "@/app/chat/follow-ups";
import type { WeeklyLetterCard as WeeklyLetterCardData } from "@/lib/reminders/comeback";
import { ChatContextSkeleton, ChatHistorySkeleton } from "@/app/chat/chat-loading";
import { useChatDraft, useChatDraftFocus } from "@/app/chat/chat-draft";
import { TeamAnnouncementCard } from "@/app/chat/team-announcement-card";
import { MilestoneCard } from "@/app/chat/milestone-card";
import { changeableNotice, NoticeCard, type ChangeableNotice } from "@/app/chat/notice-card";
import { ReasonSheet } from "@/app/components/reason-choices";
import { teamAnnouncementNote } from "@/lib/accounts/messages";
import { exampleHint, exampleSpend } from "@/lib/finance/example-money";
import { rememberSaved } from "@/lib/web/just-saved";
import { useChatContextController } from "@/app/chat/chat-context-control";
import { CHAT_CONTEXT_ERROR, CHAT_SESSION_CHANGED, invalidateAfterChatOutcome, loadOwnedChatContext } from "@/app/chat/context-data";
import { createChatEmptyStatusRefresh } from "@/app/chat/empty-status";
import type { PaymentChatEntry } from "@/app/chat/payment-entry";
import { chatSubmissionReady, linkedPaymentReplyContext, paymentLinkId } from "@/app/chat/payment-link";
import { chatReadDeadline } from "@/app/chat/read-deadline";
import { ReplyChart } from "@/app/chat/reply-chart";
import { MonthCardView } from "@/app/chat/month-card";
import { readTurnResponse, revealedWords, TURN_STREAM } from "@/app/chat/turn-stream";
import { StatsPanel } from "@/app/chat/stats-panel";
import { ChatSide } from "@/app/chat/chat-side";
import { dayName, money } from "@/app/components/money-format";
import { AlfredMark } from "@/app/components/app-shell";
import { Icon } from "@/app/onboarding/parts";
import { FillItInMyself, type SavedPayment } from "@/app/components/add-payment";
import type { SaveReceipt } from "@/lib/finance/action-router";
import { cardAnswers } from "@/lib/finance/said-day";
import { readLogCard } from "@/lib/web/log-card";
import { useCategoryLook } from "@/app/components/category-catalog";
import { toneStyle } from "@/app/components/category-look";
import { simpleLog } from "@/lib/finance/simple-log";
import { useRefreshCategories } from "@/app/components/category-catalog";
import { getGettingStartedState } from "@/app/components/getting-started-state";
import type { ChatChoice } from "@/lib/accounts/chat-choices";
import type { ChatChart, ChatMessageRecord } from "@/lib/accounts/messages";
import { mergeThread, withoutRemovedNotices, threadKey, toThreadMessage, type ThreadMessage } from "@/lib/accounts/thread";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { CHAT_REFRESH_EVENT, chatIsReadable, publishChatRead } from "@/app/chat/message-alerts";
import type { Ledger } from "@/lib/web/ledger";
import { buildChatContext, type ChatContext } from "@/lib/web/chat-context";
import { onLedgerChange } from "@/app/components/ledger-events";

import { SomethingNewInChat } from "@/app/components/something-new";
import { SetupGuideCard } from "@/app/chat/setup-guide-card";
import { SCREENSHOT_LABEL, shownUserText } from "@/lib/ocr/screenshot-body";
import "./chat.css";

type ServerMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  channel: "web" | "telegram";
  createdAt: string;
  clientId: string | null;
  chart?: ChatChart | null;
  ledgerChanged?: boolean;
  paymentNotice?: ChatMessageRecord["paymentNotice"];
  newTopic?: boolean;
  receipts?: ChatMessageRecord["receipts"];
  receiptsGone?: boolean;
  image?: boolean;
  budgetOffer?: ThreadMessage["budgetOffer"];
  checkinAsk?: ThreadMessage["checkinAsk"];
  weekly?: ThreadMessage["weekly"];
  announcement?: ThreadMessage["announcement"];
  milestone?: ThreadMessage["milestone"];
  teamAnnouncement?: ThreadMessage["teamAnnouncement"];
  setupGuide?: ThreadMessage["setupGuide"];
  moved?: ThreadMessage["moved"];
  notice?: ThreadMessage["notice"];
  choices?: ChatChoice[][];
  /** Alfred's open confirmation on this message, so Yes and No survive a reload. */
  actionId?: string | null;
  cardExpired?: boolean;
};

/** Ways to start a first chat. The examples go in the message box to change before sending; only the question sends. */
function startersFor(currency: string | undefined): Suggestion[] {
  // The example is in their own currency; until that's known it goes without one.
  const spend = currency ? exampleSpend(currency) : "Spent on lunch";
  return [
    { label: spend, text: currency ? spend : "Spent ", fill: true },
    { label: "Got paid today", text: "Got paid ", fill: true },
    { label: "What can you do?", text: "What can you do?" },
  ];
}



const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Accra" });
const calendarDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Africa/Accra" });
const validTime = (value: string) => Number.isFinite(Date.parse(value));
/** The day a message was sent, as "2026-11-29", in the same zone as its time. */
const messageDay = (value: string) => validTime(value) ? calendarDay.format(new Date(value)) : "";

/** Whether the browser has a connection; the server always assumes it does. */
function useOnline(): boolean {
  return useSyncExternalStore((change) => {
    window.addEventListener("online", change); window.addEventListener("offline", change);
    return () => { window.removeEventListener("online", change); window.removeEventListener("offline", change); };
  }, () => navigator.onLine, () => true);
}

/**
 * What a reply saved, read back from the save: a small card per payment, "Okada · 7.00 · Transport",
 * or for a budget one line, "Food budget set to 300 for December".
 */
/** How long a save's line offers Undo before it settles to "Saved". */
export const UNDO_MS = 8_000;
/** Where a saved line stands: counting down with Undo, settled as saved, or taken back. */
export type ReceiptPhase = "counting" | "saved" | "undone";

/**
 * A line counts down only for a save that arrived just now, in this visit, and only until its bar
 * runs out. After that, or after a reload, there is no Undo on it: "undo that" in chat and removing
 * it in Activity still work, and a line never offers to undo a row that may already be gone.
 */
export function receiptPhase(input: { live: boolean; ended: boolean; undone: boolean }): ReceiptPhase {
  if (input.undone) return "undone";
  return input.live && !input.ended ? "counting" : "saved";
}

/**
 * A line reads as taken back when Undo was tapped on it in this visit, or when the conversation was
 * read again and its payments were gone: undone earlier, or removed in Activity.
 */
export function lineUndone(message: Pick<ThreadMessage, "id" | "receipts" | "receiptsGone">, undone: ReadonlySet<string>): boolean {
  const last = message.receipts?.at(-1);
  return message.receiptsGone === true || (last !== undefined && undone.has(last.transactionId + message.id));
}

function Receipts({ receipts, live, busy = false, onUndo, undone = false }: { receipts: NonNullable<ThreadMessage["receipts"]>; live: boolean; busy?: boolean; onUndo: () => void; undone?: boolean }) {
  const [ended, setEnded] = useState(false);
  // Pointing at it, touching it or tabbing to Undo holds the countdown, and so does the app going to the background.
  const [held, setHeld] = useState(false);
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "hidden", () => false);
  const phase = receiptPhase({ live, ended, undone });
  return (
    <ul className="alfred-production-chat-receipts" aria-label="Saved" data-phase={phase}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onPointerDown={() => setHeld(true)} onPointerUp={(event) => { if (event.pointerType !== "mouse") setHeld(false); }} onPointerCancel={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {receipts.map((receipt, index) => {
        const last = index === receipts.length - 1;
        return (
          <li key={receipt.transactionId} className={receipt.budget ? "alfred-production-chat-receipt alfred-production-chat-receiptBudget" : "alfred-production-chat-receipt"} style={{ animationDelay: `${index * 60}ms` }}>
            <span className="alfred-production-chat-receiptMark"><Icon name={phase === "undone" ? "x" : "check"} /></span>
            <span className="alfred-production-chat-receiptText">
              {receipt.budget ? <strong>{phase === "undone" ? "Undone" : receipt.item}</strong> : (
                <>
                  <strong>{receipt.item}</strong>
                  <span>{money(Math.round(Number(receipt.amount) * 100), receipt.currency)} · {receipt.category}</span>
                </>
              )}
            </span>
            {last && phase === "counting" ? <button type="button" className="alfred-production-chat-receiptUndo" disabled={busy} onClick={onUndo}>Undo</button> : null}
            {last && phase === "saved" ? <span className="alfred-production-chat-receiptState">Saved</span> : null}
            {last && phase === "undone" && !receipt.budget ? <span className="alfred-production-chat-receiptState">Undone</span> : null}
            {last && phase === "counting" ? <i className="alfred-production-chat-receiptBar" aria-hidden="true" style={{ animationDuration: `${UNDO_MS}ms`, animationPlayState: held || hidden ? "paused" : "running" }} onAnimationEnd={() => setEnded(true)} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function subscribeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

/** True when this turn answered the card with this id: by its button, or by a typed yes or no. */
export function isSettledBy(cardId: string | null | undefined, pressed: unknown, typed: string | null | undefined): boolean {
  return Boolean(cardId) && (cardId === pressed || cardId === typed);
}

/**
 * Whether chat sends a message by itself when it opens: always a short spend the rules can read, so
 * no link can make Alfred do anything else. Onboarding's first spend goes only while the conversation
 * is still empty. A usual spend tapped on a check-in (`asks`) goes any time, because it's sent asking
 * for a Confirm card and nothing is saved until they confirm.
 */
export function saysOnOpen(input: { text: string; currency: string; historyLoaded: boolean; sendingAllowed: boolean; messageCount: number; asks?: boolean }): boolean {
  const text = input.text.trim();
  if (!text || text.length > 80 || !input.currency || !input.historyLoaded || !input.sendingAllowed) return false;
  if (input.messageCount > 0 && !input.asks) return false;
  return simpleLog(text, input.currency) !== null;
}

/** Takes back the payments a chat line saved, with the same route Activity uses to remove one. */
export async function undoPaymentSave(receipts: SaveReceipt[], request: typeof fetch = fetch): Promise<boolean> {
  const results = await Promise.all(receipts.map((receipt) => request("/api/transactions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: receipt.transactionId }) })));
  // A row already removed in Activity is as undone as it gets: the line says so instead of offering Undo again.
  return results.every((response) => response.ok || response.status === 404);
}

/** Takes back a budget saved in chat: a new one goes, a changed one gets its old amount back. Same routes as the Budgets sheet. */
export async function undoBudgetSave(receipt: SaveReceipt, request: typeof fetch = fetch): Promise<boolean> {
  if (!receipt.budget) return false;
  const response = receipt.budget.previous === null
    ? await request("/api/budgets", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ budgetId: receipt.transactionId }) })
    : await request("/api/budgets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category: receipt.category, amount: receipt.budget.previous, period: receipt.budget.period }) });
  return response.ok;
}

/** Wide screens show the month beside the conversation. */
const WEB = "(min-width: 761px)";

/** Size the draft without measuring an empty, not-yet-laid-out input. */
export function resizeChatComposer(node: { value: string; scrollHeight: number; style: Pick<CSSStyleDeclaration, "height"> }) {
  if (!node.value) {
    node.style.height = "";
    return;
  }
  node.style.height = "auto";
  node.style.height = `${Math.max(44, Math.min(node.scrollHeight, 160))}px`;
}

export function ChatPanel({
  ownerId,
  name,
  currency: profileCurrency,
  initialMessages,
  initialChoices = [],
  loadInitialChoices = false,
  loadInitialThread = false,
  ledger,
  financialsEmpty: initialFinancialsEmpty = false,
  initialQuestion = "",
  initialPaymentEntry = null,
  initialPaymentTarget = null,
  draftScope,
  requestData = fetch,
  focusInput = false,
  justSavedIds = [],
  sayOnOpen = "",
  sayAsks = false,
  backTo = null,
  fillMyself = false,
  today: formToday = "",
}: {
  ownerId: string;
  name: string;
  /** Opened from a tab's "Tell Alfred" button: after a save, the way back to that tab. */
  backTo?: { href: string; label: string } | null;
  /** Onboarding's one-tap first spend: sent once as their first message, if the conversation is still empty. */
  sayOnOpen?: string;
  /** A usual spend tapped on a check-in: sent once even into a conversation in use, asking for a Confirm card. */
  sayAsks?: boolean;
  /** For the design preview: replies to treat as saved just now, so their lines count down. */
  justSavedIds?: string[];
  /** Their own currency: for the example to start with, and for "Fill it in myself". */
  currency?: string;
  initialMessages: ThreadMessage[];
  /** Answer buttons already supplied by a caller, with deferred refresh for saved bank questions. */
  initialChoices?: ChatChoice[][];
  loadInitialChoices?: boolean;
  /** Authenticated shell is ready; source, history and optional answers load independently. */
  loadInitialThread?: boolean;
  ledger?: Ledger | null;
  /** From the server's cheap empty-account check; the full summary loads only for the context sheet. */
  financialsEmpty?: boolean | null;
  initialQuestion?: string;
  initialPaymentEntry?: PaymentChatEntry | null;
  initialPaymentTarget?: string | null;
  /** Identifies the current question/notification handoff without persisting a draft. */
  draftScope?: string;
  /** Explicit transport seam for the guarded, fictional local preview. */
  requestData?: typeof fetch;
  /** Opened from a + or "Set a budget with Alfred": the message box is ready to type in. */
  focusInput?: boolean;
  /** Opened from a tab's "Tell Alfred" button: "Fill it in myself" sits under the message box. */
  fillMyself?: boolean;
  /** Today in their timezone, for "Fill it in myself". */
  today?: string;
}) {
  const refreshCategories = useRefreshCategories();
  const [text, setText] = useChatDraft(initialQuestion, ownerId, draftScope);
  // Budget saves taken back from their line, keyed by receipt and message.
  const [undone, setUndone] = useState<Set<string>>(() => new Set());
  const undoBudget = useCallback(async (receipt: SaveReceipt, messageId: string) => {
    if (await undoBudgetSave(receipt, requestData).catch(() => false)) {
      setUndone((current) => new Set(current).add(receipt.transactionId + messageId));
    }
  }, [requestData]);
  // A payment filled in by hand shows its saved line, with Undo, until the next message.
  const [handSaved, setHandSaved] = useState<{ receipt: SaveReceipt; at: string } | null>(null);
  // Saves that arrived in this visit: only their lines count down with Undo.
  const [justSaved, setJustSaved] = useState<Set<string>>(() => new Set(justSavedIds));
  const showHandSaved = useCallback((saved?: SavedPayment) => {
    if (!saved) return;
    setHandSaved({ receipt: { transactionId: saved.transactionId, item: saved.description, amount: saved.amount, currency: saved.currency, category: saved.category, date: saved.transactionDate }, at: new Date().toISOString() });
    // The tab they go back to says it too, so a save made by hand is never only a line in chat.
    rememberSaved(typeof window === "undefined" ? undefined : window.sessionStorage, { item: saved.description, amount: saved.amount, currency: saved.currency, category: saved.category });
  }, []);
  // A payment's Undo takes back exactly the payments on that line, however many saves came after it.
  const undoPayments = useCallback(async (receipts: SaveReceipt[], messageId: string) => {
    if (await undoPaymentSave(receipts, requestData).catch(() => false)) {
      setUndone((current) => new Set(current).add(receipts.at(-1)!.transactionId + messageId));
    }
  }, [requestData]);
  const { restore: restoreDraftFocus } = useChatDraftFocus(draftScope);
  const [messages, setMessages] = useState<ThreadMessage[]>(initialMessages);
  const [choices, setChoices] = useState<ChatChoice[][]>(initialChoices);
  // "Always for …" under a payment question, by card: a tapped or typed answer remembers the payee only when its card's is on.
  const [alwaysFor, setAlwaysFor] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // The logged card whose "What was this?" sheet is open.
  const [changing, setChanging] = useState<ChangeableNotice | null>(null);
  const [error, setError] = useState("");
  const [paymentEntry, setPaymentEntry] = useState(initialPaymentEntry);
  const paymentEntryCurrent = useRef(initialPaymentEntry);
  const deferredHistory = useRef<ThreadMessage[]>([]);
  const publishPaymentEntry = useCallback((entry: PaymentChatEntry | null) => { paymentEntryCurrent.current = entry; setPaymentEntry(entry); }, []);
  const [activePaymentTarget, setActivePaymentTarget] = useState(paymentLinkId(initialPaymentTarget));
  const [historyLoaded, setHistoryLoaded] = useState(!loadInitialThread);
  const [sessionChanged, setSessionChanged] = useState(false);
  const historyLoadedCurrent = useRef(!loadInitialThread);
  const [readProgress, setReadProgress] = useState<Partial<Record<ChatReadProgress["part"], ChatReadProgress>>>({
    history: { part: "history", state: loadInitialThread ? "loading" : "ready" },
    payment: { part: "payment", state: initialPaymentEntry?.state === "unavailable" ? "error" : initialPaymentTarget && initialPaymentEntry?.state !== "ready" ? "loading" : "ready" },
  });
  // A payment link that couldn't be opened leaves an ordinary conversation, so what they type next is about something else.
  const newTopic = Boolean(activePaymentTarget) && readProgress.payment?.state === "error";
  const checkedInitialEmpty = useRef(initialFinancialsEmpty !== null);
  const [contextLedger, setContextLedger] = useState<ChatContext | null>(() => ledger ? buildChatContext(ledger) : null);
  const [contextError, setContextError] = useState("");
  const [contextVersion, setContextVersion] = useState(0);
  // Keep the last confirmed answer during rechecks. null means status is unavailable
  // or the owner changed; it never proves a fresh account.
  const [knownEmpty, setKnownEmpty] = useState<boolean | null>(ledger ? getGettingStartedState(ledger).isEmpty : initialFinancialsEmpty);
  const financialsEmpty = contextLedger ? contextLedger.setup.isEmpty : knownEmpty === true;
  const [statsOpen, setStatsOpen] = useChatContextController(!financialsEmpty && !sessionChanged);
  const emptyStatus = useMemo(() => createChatEmptyStatusRefresh(ownerId, setKnownEmpty, requestData), [ownerId, requestData]);
  const contextDirty = useRef(!ledger);
  const contextRequest = useRef<AbortController | null>(null);
  const contextOwner = useRef(ownerId);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Pictures sent from this screen, shown from the browser's own copy until the page reloads.
  const sentImages = useRef(new Map<string, string>());
  const sentFiles = useRef(new Map<string, File>());
  const sending = useRef(false);
  const stickToBottom = useRef(!initialPaymentTarget);
  // What Alfred is doing while a reply is worked out, then the reply appearing word by word.
  const [step, setStep] = useState<string | null>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const keepAtBottom = useCallback(() => {
    const node = threadRef.current;
    if (node && stickToBottom.current) node.scrollTop = node.scrollHeight;
  }, []);
  const publishVisibleChat = useCallback(() => {
    const latest = messages.filter(message => message.role === "assistant" && message.status === "sent" && message.text.trim()).at(-1);
    const active = historyLoaded && !sessionChanged && !statsOpen && stickToBottom.current && chatIsReadable();
    publishChatRead({ ownerId, messageId: active ? latest?.id ?? null : null, active });
  }, [ownerId, messages, historyLoaded, sessionChanged, statsOpen]);
  useEffect(() => {
    const frame = requestAnimationFrame(publishVisibleChat);
    const interval = setInterval(publishVisibleChat, 15000);
    window.addEventListener("focus", publishVisibleChat); window.addEventListener("blur", publishVisibleChat); document.addEventListener("visibilitychange", publishVisibleChat);
    return () => {
      cancelAnimationFrame(frame); clearInterval(interval);
      window.removeEventListener("focus", publishVisibleChat); window.removeEventListener("blur", publishVisibleChat); document.removeEventListener("visibilitychange", publishVisibleChat);
    };
  }, [ownerId, publishVisibleChat]);
  useEffect(() => () => { publishChatRead({ ownerId, messageId: null, active: false }); }, [ownerId]);
  const selectedPaymentArticle = useRef<HTMLElement>(null);
  const paymentEntryScrolled = useRef(false);
  /** The payment a notification opened stays in view while the rest of the conversation loads in around it, until they touch the thread. */
  const holdPaymentCard = useRef(false);
  const observedAssistant = useRef(initialMessages.filter((message) => message.role === "assistant").at(-1)?.id);
  const refreshQueued = useRef(false);
  const threadRefresh = useRef<ReturnType<typeof createOwnedChatThreadRefresh> | null>(null);

  const loadContext = useCallback(async () => {
    if (!contextDirty.current || contextRequest.current) return;
    const request = new AbortController();
    const requestedOwner = ownerId;
    contextRequest.current = request;
    setContextError("");
    try {
      const next = await loadOwnedChatContext(requestedOwner, request.signal, requestData);
      if (request.signal.aborted || contextOwner.current !== requestedOwner) return;
      setContextLedger(next);
      setKnownEmpty(next.setup.isEmpty);
      contextDirty.current = false;
    } catch (error) {
      if (!request.signal.aborted) setContextError(error instanceof Error && error.message === CHAT_SESSION_CHANGED ? CHAT_SESSION_CHANGED : CHAT_CONTEXT_ERROR);
    } finally {
      if (contextRequest.current === request) {
        contextRequest.current = null;
      }
    }
  }, [ownerId, requestData]);

  const invalidateContext = useCallback(() => {
    contextDirty.current = true;
    contextRequest.current?.abort();
    contextRequest.current = null;
    setContextLedger(null);
    setContextVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (contextOwner.current === ownerId) return;
    contextOwner.current = ownerId;
    invalidateContext();
    setKnownEmpty(null);
    setContextError("");
  }, [ownerId, invalidateContext]);

  useEffect(() => {
    if (!statsOpen) return;
    let active = true;
    // Start after the sheet renders, and ignore a sheet closed before that happens.
    queueMicrotask(() => { if (active) void loadContext(); });
    return () => { active = false; };
  }, [statsOpen, contextVersion, loadContext]);

  // On wide screens the month sits beside the conversation, so it loads with the page instead of with the sheet.
  useEffect(() => {
    if (sessionChanged || !window.matchMedia(WEB).matches) return;
    let active = true;
    queueMicrotask(() => { if (active) void loadContext(); });
    return () => { active = false; };
  }, [contextVersion, loadContext, sessionChanged]);

  // Writes can add or remove the last record; recheck the cheap server rule in either case.
  const afterOutcome = useCallback((ledgerChanged: boolean | undefined) => {
    invalidateAfterChatOutcome(ledgerChanged, invalidateContext, refreshCategories);
    void emptyStatus.refresh(ledgerChanged);
  }, [invalidateContext, emptyStatus, refreshCategories]);
  const afterOutcomeRef = useRef(afterOutcome);
  useEffect(() => { afterOutcomeRef.current = afterOutcome; }, [afterOutcome]);
  // A payment added, changed or removed from Activity leaves this month's totals stale, even while this screen is kept.
  useEffect(() => onLedgerChange(() => afterOutcomeRef.current(true)), []);

  const publishThread = useCallback((payload: ThreadRefreshPayload) => {
    if (payload.paymentEntry !== undefined) publishPaymentEntry(payload.paymentEntry);
    setMessages((current) => {
      const incoming = payload.messages.map(serverMessage);
      if (payload.part === "history") deferredHistory.current = incoming;
      // History and the full thread read carry the recent window, so a notice missing from them was taken back.
      const next = mergeThread(payload.part === "history" || payload.part === "thread" || payload.part === undefined ? withoutRemovedNotices(current, incoming) : current, incoming);
      // A later history packet must not replace the selected source's current
      // acknowledgement with an older saved purpose question.
      return paymentEntryCurrent.current?.state === "ready" ? mergeThread(mergeThread(next, deferredHistory.current), [toThreadMessage(paymentEntryCurrent.current.message)]) : activePaymentTarget ? next.filter(message => !(message.role === "assistant" && message.paymentNotice?.bankMessageId === activePaymentTarget && message.clientId?.startsWith("bank_notice_"))) : next;
    });
    if (payload.choices !== undefined) setChoices(payload.choices);
    const assistant = payload.messages.filter((message) => message.role === "assistant").at(-1);
    if (assistant && assistant.id !== observedAssistant.current) {
      observedAssistant.current = assistant.id;
      afterOutcome(assistant.ledgerChanged);
    }
  }, [afterOutcome, publishPaymentEntry, activePaymentTarget]);
  const onReadProgress = useCallback((progress: ChatReadProgress) => {
    if (progress.sessionChanged) {
      setText("");
      setSessionChanged(true); setMessages([]); deferredHistory.current = []; publishPaymentEntry({ state: "unavailable" });
      setChoices([]); setHistoryLoaded(false); historyLoadedCurrent.current = false; setKnownEmpty(null); invalidateContext();
    }
    setReadProgress(current => ({ ...current, [progress.part]: progress }));
    if (progress.state === "loading" && (progress.part === "payment" || progress.part === "choices") || progress.state === "error" && progress.part === "choices") setChoices([]);
    if (progress.part === "payment" && progress.state === "error") publishPaymentEntry({ state: "unavailable" });
    if ((progress.part === "history" || progress.part === "thread") && progress.state === "ready") {
      setHistoryLoaded(true);
      historyLoadedCurrent.current = true;
      if (!checkedInitialEmpty.current && !initialPaymentTarget) { checkedInitialEmpty.current = true; void emptyStatus.refresh(true); }
    }
  }, [publishPaymentEntry, initialPaymentTarget, emptyStatus, invalidateContext, setText]);
  const refreshThread = useCallback(() => {
    if (sending.current) { refreshQueued.current = true; return; }
    void threadRefresh.current?.refresh();
  }, []);

  useEffect(() => {
    emptyStatus.activate();
    return () => emptyStatus.dispose();
  }, [emptyStatus]);

  useEffect(() => () => { contextRequest.current?.abort(); }, []);

  // A dashboard question is a draft, never an automatic financial action or POST.
  useEffect(() => {
    const node = inputRef.current;
    if (!node || restoreDraftFocus(node) || !(initialQuestion || focusInput)) return;
    node.focus({ preventScroll: true });
    node.setSelectionRange(node.value.length, node.value.length);
  }, [initialQuestion, focusInput, restoreDraftFocus]);

  useEffect(() => {
    if (paymentEntry?.state !== "ready" || !activePaymentTarget || paymentEntryScrolled.current) return;
    const node = selectedPaymentArticle.current;
    if (!node) return;
    paymentEntryScrolled.current = true;
    holdPaymentCard.current = true;
    stickToBottom.current = false;
    if (threadRef.current) centerIn(threadRef.current, node);
    node.focus({ preventScroll: true });
  }, [paymentEntry, activePaymentTarget, messages]);

  useEffect(() => {
    const node = threadRef.current;
    if (!node) return;
    const alignThread = () => {
      const card = selectedPaymentArticle.current;
      if (holdPaymentCard.current && card) { centerIn(node, card); return; }
      if (stickToBottom.current) node.scrollTop = messages.length > 0 || busy ? node.scrollHeight : 0;
    };
    alignThread();
    // The thread grows after its messages are drawn (answer chips, charts, saved lines, fonts): stay at the bottom through that too.
    const observer = new ResizeObserver(alignThread);
    const watch = () => { observer.disconnect(); observer.observe(node); for (const child of node.children) observer.observe(child); };
    watch();
    const swapped = new MutationObserver(watch);
    swapped.observe(node, { childList: true });
    return () => { observer.disconnect(); swapped.disconnect(); };
  }, [messages, busy]);

  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    resizeChatComposer(node);
  }, [text]);

  useEffect(() => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId)) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`alfred-messages-${ownerId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `owner_id=eq.${ownerId}` },
        (payload) => {
          const row = payload.new as {
            id?: string;
            owner_id?: string;
            role?: string;
            body?: string;
            channel?: string;
            created_at?: string;
            client_id?: string | null;
            intent?: string | null;
            meta?: { chart?: ChatChart; ledgerChanged?: boolean; paymentNotice?: ChatMessageRecord["paymentNotice"];newTopic?:boolean; receipts?: ChatMessageRecord["receipts"]; budgetOffer?: ChatMessageRecord["budgetOffer"]; checkinAsk?: ChatMessageRecord["checkinAsk"]; weekly?: ChatMessageRecord["weekly"]; announcement?: ChatMessageRecord["announcement"]; milestone?: ChatMessageRecord["milestone"]; teamAnnouncement?: { title?: unknown; gotIt?: unknown; updates?: unknown }; setupGuide?: ChatMessageRecord["setupGuide"]; moved?: ChatMessageRecord["moved"]; notice?: ChatMessageRecord["notice"] } | null;
          };
          if (!active || row.owner_id !== ownerId || !row.id || (row.role !== "user" && row.role !== "assistant")) return;
          if (row.channel !== "web" && row.channel !== "telegram") return;
          // The selected alert is rendered from current owned source evidence,
          // not a possibly stale notice body racing its push delivery.
          if (activePaymentTarget && row.role === "assistant" && row.intent?.startsWith("automation:") && row.meta?.paymentNotice?.bankMessageId === activePaymentTarget) {
            refreshThread();
            return;
          }
          const incoming: ThreadMessage = {
            id: row.id,
            role: row.role,
            text: row.body ?? "",
            channel: row.channel,
            createdAt: row.created_at ?? new Date(0).toISOString(),
            clientId: row.client_id ?? null,
            status: "sent",
            chart: row.meta?.chart ?? null,
            paymentNotice: row.meta?.paymentNotice,
            newTopic: row.meta?.newTopic,
            ...(row.meta?.receipts?.length ? { receipts: row.meta.receipts } : {}),
            ...(row.meta?.budgetOffer ? { budgetOffer: { ...row.meta.budgetOffer, open: true } } : {}),
            ...(row.meta?.checkinAsk ? { checkinAsk: row.meta.checkinAsk } : {}),
            ...(row.meta?.weekly ? { weekly: row.meta.weekly } : {}),
            ...(row.meta?.announcement ? { announcement: { id: row.meta.announcement, open: true } } : {}),
            ...(row.meta?.milestone ? { milestone: row.meta.milestone } : {}),
            ...(teamAnnouncementNote(row.meta?.teamAnnouncement) ? { teamAnnouncement: teamAnnouncementNote(row.meta?.teamAnnouncement) } : {}),
            ...(row.meta?.setupGuide ? { setupGuide: row.meta.setupGuide } : {}),
            ...(row.meta?.moved ? { moved: row.meta.moved } : {}),
            ...(row.meta?.notice ? { notice: row.meta.notice } : {}),
          };
          setMessages((current) => mergeThread(current, [incoming]));
          if (row.role === "assistant" && (row.channel === "telegram" || row.intent?.startsWith("automation:"))) {
            observedAssistant.current = row.id;
            afterOutcome(row.meta?.ledgerChanged);
            setChoices([]);
            refreshThread();
          }
        },
      )
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [ownerId, afterOutcome, refreshThread, activePaymentTarget]);

  useEffect(() => {
    const refresh = createOwnedChatThreadRefresh(ownerId, publishThread, requestData, activePaymentTarget, { progressive: true, onProgress: onReadProgress });
    threadRefresh.current = refresh;
    if (loadInitialChoices || loadInitialThread) refreshThread();
    function onVisible() { if (document.visibilityState === "visible") refreshThread(); }
    function onMessageUpdate(event: Event) {
      const detail = (event as CustomEvent<{ ownerId?: string; latestMessageId?: string | null }>).detail;
      if (detail?.ownerId === ownerId && (detail.latestMessageId === null || paymentLinkId(detail.latestMessageId))) refreshThread();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener(CHAT_REFRESH_EVENT, onMessageUpdate);
    return () => {
      refresh.dispose();
      if (threadRefresh.current === refresh) threadRefresh.current = null;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener(CHAT_REFRESH_EVENT, onMessageUpdate);
    };
  }, [ownerId, publishThread, refreshThread, loadInitialChoices, loadInitialThread, activePaymentTarget, requestData, onReadProgress]);

  function letGoOfPaymentCard() { holdPaymentCard.current = false; }

  function onThreadScroll() {
    const node = threadRef.current;
    if (!node) return;
    if (!holdPaymentCard.current) stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 96;
    publishVisibleChat();
  }

  async function send(body: Record<string, unknown>, userText?: string, clientId?: string, card?: ThreadMessage) {
    if (sending.current || sessionChanged) return;
    holdPaymentCard.current = false;
    if (!chatSubmissionReady(activePaymentTarget, paymentEntry, historyLoaded, newTopic && typeof body.text === "string")) return;
    let completed = false;
    let sessionRejected = false;
    sending.current = true;
    setBusy(true);
    setError("");
    setHandSaved(null);
    setStep(null);
    setRevealing(null);
    const shownChoices = choices;
    // A tap answers its own card; typed words answer the card the conversation is on.
    const answering = card ?? (paymentEntry?.state === "ready" ? messages.find((message) => isSelectedPaymentMessage(message, paymentEntry)) : visibleMessages.at(-1));
    const remembering = Boolean(answering && alwaysFor.has(threadKey(answering))) && (typeof body.text === "string" || typeof body.choice === "string") && Boolean(answering && cardOptions(answering).flat().some((item) => item.remember !== undefined));
    if (answering) setAlwaysFor((current) => { const next = new Set(current); next.delete(threadKey(answering)); return next; });
    threadRefresh.current?.cancel();
    setChoices([]);
    const bodyClientId = typeof body.clientId === "string" ? body.clientId : undefined;
    const turnId = clientId ?? bodyClientId ?? (userText ? crypto.randomUUID() : undefined);
    const original = turnId ? messages.find((message) => message.role === "user" && message.clientId === turnId) : undefined;
    const startsNewTopic = typeof body.text === "string" && (original ? Boolean(original.newTopic) : newTopic);
    const replyToPayment = card?.paymentNotice && typeof body.choice === "string" ? card.paymentNotice : (typeof body.text === "string" || typeof body.choice === "string")
      ? startsNewTopic ? undefined : linkedPaymentReplyContext(messages, turnId, paymentEntry ? paymentEntry.state === "ready" ? paymentEntry.message.paymentNotice : null : undefined)
      : undefined;
    if (userText && turnId) {
      setMessages((current) => {
        const exists = current.some((message) => message.role === "user" && message.clientId === turnId);
        if (exists) {
          return current.map((message) =>
            message.role === "user" && message.clientId === turnId ? { ...message, text: userText, status: "sending" } : message,
          );
        }
        return mergeThread(current, [
          {
            id: turnId,
            role: "user",
            text: userText,
            channel: "web",
            createdAt: new Date().toISOString(),
            clientId: turnId,
            status: "sending",
            paymentNotice: replyToPayment ?? undefined,
            newTopic: startsNewTopic || undefined,
          },
        ]);
      });
      setText((current) => (current.trim() === userText ? "" : current));
      stickToBottom.current = true;
    }
    try {
      const response = await requestData("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", accept: `${TURN_STREAM}, application/json` },
        body: JSON.stringify({ ...body, clientId: turnId, ...(remembering ? { remember: true } : {}), ...(paymentLinkId(ownerId) ? { expectedOwnerId: paymentLinkId(ownerId) } : {}), ...((typeof body.text === "string" || typeof body.choice === "string") ? { replyToPayment: replyToPayment ?? null } : {}), ...(startsNewTopic ? { newTopic: true } : {}) }),
      });
      const { ok: responseOk, payload } = await readTurnResponse<{
        ok?: boolean;
        text?: string;
        actionId?: string | null;
        messages?: ServerMessage[];
        choices?: ChatChoice[][];
        ledgerChanged?: boolean;
        sessionChanged?: boolean;
        settledActionId?: string;
      }>(response, setStep);
      if (payload.sessionChanged) {
        sessionRejected = true;
        onReadProgress({ part: "thread", state: "error", sessionChanged: true, text: "Your session changed. Reload this page to continue." });
        return;
      }
      if (!responseOk || !payload.ok) {
        afterOutcome(undefined);
        if (userText && turnId) markFailed(turnId);
        setError(payload.text || "Alfred could not complete that request.");
        setChoices(refreshQueued.current ? [] : shownChoices);
        return;
      }
      setChoices(payload.choices ?? []);
      // The saved reply now carries the binding; future ordinary conversation
      // follows that response rather than reselecting the notification forever.
      publishPaymentEntry(null);
      setActivePaymentTarget(null);
      setHistoryLoaded(true);
      historyLoadedCurrent.current = true;
      completed = true;
      const incoming = (payload.messages ?? []).map((message, index, all) => {
        const view = serverMessage(message);
        const isLastAssistant = message.role === "assistant" && index === all.length - 1;
        return isLastAssistant ? { ...view, actionId: payload.actionId ?? null } : view;
      });
      setMessages((current) =>
        mergeThread(
          current.map((message) =>
            // A card is answered by its button or by a typed yes or no. Either way it's settled, never "Not saved".
            isSettledBy(message.actionId, body.actionId, payload.settledActionId) ? { ...message, settled: true }
              // A card's buttons go once it's answered; the other waiting cards keep theirs.
              : card && threadKey(message) === threadKey(card) ? { ...message, choices: undefined } : message,
          ),
          incoming,
        ),
      );
      const saved = incoming.filter((message) => message.role === "assistant" && message.receipts?.length).map((message) => message.id);
      if (saved.length) setJustSaved((current) => new Set([...current, ...saved]));
      // Alfred's words type out; a Milestones card under them plays its own motion once they're in.
      const lastAssistant = incoming.filter((message) => message.role === "assistant" && !message.milestone).at(-1);
      if (lastAssistant) observedAssistant.current = lastAssistant.id;
      if (lastAssistant && lastAssistant.chart?.kind !== "month" && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) setRevealing(lastAssistant.id);
      // Only a server-observed write (or an older unknown outcome) invalidates financial context.
      afterOutcome(payload.ledgerChanged);
    } catch {
      afterOutcome(undefined);
      if (userText && turnId) markFailed(turnId);
      setError("Alfred could not reach the server.");
      setChoices(refreshQueued.current ? [] : shownChoices);
    } finally {
      sending.current = false;
      setBusy(false);
      setStep(null);
      if (sessionRejected || completed && activePaymentTarget) refreshQueued.current = false;
      else if (refreshQueued.current || loadInitialThread && !historyLoadedCurrent.current) { refreshQueued.current = false; refreshThread(); }
    }
  }

  async function uploadImage(file: File, again?: string) {
    if (sending.current || sessionChanged) return;
    if (!newTopic && activePaymentTarget && paymentEntry?.state !== "ready" || !activePaymentTarget && !historyLoaded) return;
    sending.current = true;
    setBusy(true);
    setError("");
    threadRefresh.current?.cancel();
    setChoices([]);
    const turnId = again ?? crypto.randomUUID();
    sentFiles.current.set(turnId, file);
    const [read, shown] = await Promise.all([shrinkImage(file, 1800, 0.88), shrinkImage(file, 720, 0.8)]);
    const preview = shown.type === "image/jpeg" ? shown : null;
    if (preview && !sentImages.current.has(turnId)) sentImages.current.set(turnId, URL.createObjectURL(preview));
    setMessages((current) =>
      mergeThread(current, [
        { id: turnId, role: "user", text: SCREENSHOT_LABEL, channel: "web", createdAt: new Date().toISOString(), clientId: turnId, status: "sending", ...(preview ? { image: true as const } : {}) },
      ]),
    );
    stickToBottom.current = true;
    try {
      const form = new FormData();
      form.set("clientId", turnId);
      form.set("image", read);
      if (preview) form.set("preview", preview);
      const response = await requestData("/api/chat/image", { method: "POST", body: form });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        text?: string;
        actionId?: string | null;
        messages?: ServerMessage[];
        ledgerChanged?: boolean;
      };
      if (!response.ok || !payload.ok) {
        afterOutcome(undefined);
        markFailed(turnId);
        setError(payload.text || "Alfred couldn't read that image.");
        return;
      }
      const incoming = (payload.messages ?? []).map((message, index, all) => {
        const view = serverMessage(message);
        return message.role === "assistant" && index === all.length - 1 ? { ...view, actionId: payload.actionId ?? null } : view;
      });
      setMessages((current) => mergeThread(current, incoming));
      afterOutcome(payload.ledgerChanged);
    } catch {
      afterOutcome(undefined);
      markFailed(turnId);
      setError("Alfred could not reach the server.");
    } finally {
      sending.current = false;
      setBusy(false);
      if (refreshQueued.current) { refreshQueued.current = false; refreshThread(); }
    }
  }

  function markFailed(turnId: string) {
    setMessages((current) =>
      current.map((message) =>
        message.role === "user" && message.clientId === turnId ? { ...message, status: "failed" } : message,
      ),
    );
  }

  function submitText(value: string, clientId?: string) {
    const trimmed = value.trim();
    if (!trimmed || sending.current) return;
    void send({ text: trimmed }, trimmed, clientId);
  }

  function pickSuggestion(suggestion: Suggestion) {
    if (suggestion.fill) {
      setText(suggestion.text);
      requestAnimationFrame(() => {
        const node = inputRef.current;
        if (!node) return;
        node.focus();
        node.setSelectionRange(suggestion.text.length, suggestion.text.length);
      });
      return;
    }
    submitText(suggestion.text);
  }

  function canRetry(message: ThreadMessage, index: number): boolean {
    if (message.role !== "user" || busy || !message.clientId || message.status === "sending") return false;
    // A picture can only go again while this screen still has it.
    if (message.image && !sentFiles.current.has(message.clientId)) return false;
    if (message.status === "failed") return true;
    return index === messages.length - 1 && !messages.slice(index + 1).some((item) => item.role === "assistant");
  }

  // Until the owned history read finishes, only a freshly verified selected
  // payment and an explicitly sent local turn are safe to show as conversation.
  const visibleMessages = historyLoaded ? messages : messages.filter(message => isSelectedPaymentMessage(message, paymentEntry) || message.role === "user" && (message.status === "sending" || message.status === "failed"));
  const empty = visibleMessages.length === 0;
  const showWelcome = empty && historyLoaded && !activePaymentTarget;
  const historyLoading = !historyLoaded && !sessionChanged && readProgress.history?.state !== "error";
  const sourceReady = paymentEntry?.state === "ready" && paymentEntry.bankMessageId === activePaymentTarget;
  const sendingAllowed = !sessionChanged && chatSubmissionReady(activePaymentTarget, paymentEntry, historyLoaded, newTopic);
  const saidOnOpen = useRef(false);
  useEffect(() => {
    if (saidOnOpen.current || !saysOnOpen({ text: sayOnOpen, currency: profileCurrency ?? "", historyLoaded, sendingAllowed, messageCount: messages.length, asks: sayAsks })) return;
    saidOnOpen.current = true;
    // Out of the address first, so a reload or the back button never sends it again.
    try { window.history.replaceState(window.history.state, "", "/chat"); } catch { /* The address just keeps it; the empty-conversation check still holds. */ }
    const said = sayOnOpen.trim();
    // A usual spend asks with a Confirm card, however this account saves things it's told.
    if (sayAsks) { if (!sending.current) void send({ text: said, ask: true }, said); } else submitText(sayOnOpen);
    // submitText and send are this render's own; the facts above are what decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sayOnOpen, sayAsks, profileCurrency, historyLoaded, sendingAllowed, messages.length]);
  const last = visibleMessages.at(-1);
  /** The buttons a card shows: a waiting automation card's own, else the open question's on the newest card or the opened payment. */
  function cardOptions(message: ThreadMessage): ChatChoice[][] {
    if (message.notice && message.paymentNotice?.requiresPurpose && message.choices?.length) return message.choices;
    if (message.actionId && !message.settled) return [];
    return (paymentEntry?.state === "ready" ? isSelectedPaymentMessage(message, paymentEntry) : message === last) ? choices : [];
  }
  function switchAlways(message: ThreadMessage, on: boolean) {
    setAlwaysFor((current) => { const next = new Set(current); if (on) next.add(threadKey(message)); else next.delete(threadKey(message)); return next; });
  }
  // Only the newest save can be undone from its line: Undo takes back the entry added last.
  const online = useOnline();
  const today = messageDay(new Date().toISOString());
  // The newest card keeps its buttons while the conversation goes on. A newer card takes its place, and answering
  // that one never hands the buttons back to an older card (the server closes it too).
  const lastCard = messages.findLast((message) => message.role === "assistant" && message.actionId);
  const liveActionId = lastCard?.actionId && !lastCard.settled ? lastCard.actionId : null;
  // Setting up automated logging: only the newest card keeps its buttons, and while it waits on one, nothing else is suggested.
  const liveSetupId = messages.findLast((message) => message.setupGuide)?.id;
  const showFollowUps = historyLoaded && !busy && last?.role === "assistant" && !(last.actionId && !last.settled) && !(last.setupGuide && last.setupGuide.step !== "done") && text.length === 0;

  return (
    <div className="alfred-production-chat">
      <section className="alfred-production-chat-conversation" data-empty={showWelcome} aria-label="Chat with Alfred">
        <h1 className="sr-only">Chat</h1>
        {sessionChanged ? <div className="mx-6 mt-3 text-sm text-danger" role="alert"><p>Your session changed. Reload this page to continue.</p><a className="alfred-chat-answer-chip mt-2" href={activePaymentTarget ? `/chat?payment=${activePaymentTarget}` : "/chat"}>Reload</a></div> : null}

        {activePaymentTarget && !sourceReady ? <div className="mx-6 mt-3 text-sm text-muted" role="status" aria-busy={readProgress.payment?.state === "loading"}><p>{readProgress.payment?.state === "loading" ? "Opening this payment…" : "I couldn't open this payment. Try again."}</p>{readProgress.payment?.state !== "loading" ? <div className="mt-2 flex flex-wrap gap-2"><button type="button" className="alfred-chat-answer-chip" onClick={refreshThread}>Try again</button></div> : null}</div> : paymentEntry?.state === "unavailable" ? <p className="mx-6 mt-3 text-sm text-muted" role="status">I couldn&apos;t open that payment alert. Your conversation is still here.</p> : null}
        {readProgress.choices?.state === "error" ? <div className="mx-6 mt-3 text-sm text-muted" role="status"><p>The answer choices couldn&apos;t load. You can type your reply or try again.</p><button type="button" className="alfred-chat-answer-chip mt-2" onClick={refreshThread}>Try again</button></div> : null}

        {online ? null : <p className="alfred-production-chat-offline" role="status"><svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M15.4931 5.05688C15.4775 4.92414 15.4353 4.79592 15.369 4.67984C15.3028 4.56377 15.2138 4.46222 15.1075 4.38125C13.0648 2.82731 10.5666 1.99035 8.00001 2C5.43341 1.99035 2.93525 2.82731 0.892507 4.38125C0.786173 4.46222 0.697229 4.56377 0.630977 4.67984C0.564725 4.79592 0.522521 4.92414 0.506882 5.05688C0.491163 5.18928 0.502681 5.3235 0.540728 5.4513C0.578776 5.57909 0.64255 5.69775 0.728132 5.8L7.22813 13.6394C7.32209 13.7528 7.44007 13.8441 7.57355 13.9064C7.70703 13.9688 7.85268 14.0007 8.00001 14C8.14691 14.0004 8.29208 13.9682 8.4251 13.9059C8.55812 13.8435 8.67569 13.7525 8.76938 13.6394L15.2694 5.8C15.3554 5.69795 15.4196 5.57938 15.4581 5.45158C15.4966 5.32378 15.5085 5.18945 15.4931 5.05688ZM8.00001 13L1.50563 5.17125C3.37317 3.7538 5.65549 2.99076 8.00001 3C10.3445 2.99076 12.6268 3.7538 14.4944 5.17125L8.00001 13Z" /></svg>You’re offline</p>}
        <div ref={threadRef} tabIndex={0} className="alfred-production-chat-scroll" aria-busy={busy || historyLoading} onScroll={onThreadScroll} onTouchStart={letGoOfPaymentCard} onWheel={letGoOfPaymentCard} onKeyDown={letGoOfPaymentCard}>
          {!historyLoaded && !sessionChanged && readProgress.history?.state === "error" ? <div className="alfred-production-chat-historyError" role="status"><p>Your conversation couldn&apos;t load. Please try again.</p><button type="button" className="alfred-chat-answer-chip mt-2" onClick={refreshThread}>Try again</button></div> : null}
          {!empty ? (
            <div className="alfred-production-chat-thread" role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions">
              {visibleMessages.map((message, index) => [
                messageDay(message.createdAt) && messageDay(message.createdAt) !== messageDay(visibleMessages[index - 1]?.createdAt ?? "") ? <div key={`day:${threadKey(message)}`} className="alfred-production-chat-day"><span suppressHydrationWarning>{dayName(messageDay(message.createdAt), today)}</span></div> : null,
                message.milestone ? (
                  revealing && justArrived(message.createdAt) ? null : <article key={threadKey(message)} className="alfred-production-chat-milestone"><MilestoneCard note={message.milestone} fresh={justArrived(message.createdAt)} /></article>
                ) : message.role === "assistant" && (message.notice || message.moved) ? (
                  // A payment read from a text is a notice: no Alfred mark, full width, with its question and answers inside.
                  <article key={threadKey(message)} ref={isSelectedPaymentMessage(message, paymentEntry) ? selectedPaymentArticle : undefined} tabIndex={isSelectedPaymentMessage(message, paymentEntry) ? -1 : undefined} data-payment-selected={isSelectedPaymentMessage(message, paymentEntry) || undefined} className="alfred-production-chat-notice">
                    <NoticeCard message={message} onChange={!busy && !cardOptions(message).length && changeableNotice(message) ? () => setChanging(changeableNotice(message)) : undefined}>{!newTopic && !busy && cardOptions(message).length ? <AnswerChoices id={threadKey(message)} choices={cardOptions(message)} always={alwaysFor.has(threadKey(message))} onAlways={(on) => switchAlways(message, on)} onChoose={(item) => void send({ choice: item.choice }, item.label, undefined, message)} /> : null}</NoticeCard>
                  </article>
                ) : message.role === "assistant" && message.chart?.kind === "month" ? (
                  // How's my month: the card is the whole answer, full width, with no words over it.
                  <article key={threadKey(message)} className="alfred-production-chat-notice"><MonthCardView card={message.chart} onAsk={busy ? undefined : (value) => submitText(value)} /></article>
                ) : message.role === "assistant" ? (
                <article key={threadKey(message)} ref={isSelectedPaymentMessage(message, paymentEntry) ? selectedPaymentArticle : undefined} tabIndex={isSelectedPaymentMessage(message, paymentEntry) ? -1 : undefined} data-payment-selected={isSelectedPaymentMessage(message, paymentEntry) || undefined} className="alfred-production-chat-assistant">
                  <div className="alfred-production-chat-messageIdentity"><AlfredMark size="size-7" /><span className="sr-only">Alfred</span>{message.channel === "telegram" ? <TelegramBadge /> : null}</div>
                  <div className="alfred-production-chat-assistantContent">
                    {message.id === revealing ? (
                      // The reply arriving: its words first, then its chart, answers and buttons.
                      <div className="alfred-production-chat-bubble"><RevealText text={message.text} onTick={keepAtBottom} onDone={() => setRevealing(null)} /></div>
                    ) : message.announcement ? (
                      // A feature announcement is one card: Alfred's words, the picture and the answers together.
                      <SomethingNewInChat id={message.announcement.id} text={message.text} open={message.announcement.open} onAnswered={refreshThread} />
                    ) : message.setupGuide ? (
                      <SetupGuideCard step={message.setupGuide.step} text={message.text} live={message.id === liveSetupId} onMoved={refreshThread} />
                    ) : message.teamAnnouncement ? (
                      <TeamAnnouncementCard id={message.id} title={message.teamAnnouncement.title} text={message.text} updates={message.teamAnnouncement.updates} gotIt={message.teamAnnouncement.gotIt} onGotIt={refreshThread} />
                    ) : message.actionId && !message.settled && message.actionId === liveActionId ? (
                      // Alfred is waiting for a yes or no: the question and its two answers sit together, and the
                      // payment's answer chips stay hidden so there's only one thing to do.
                      <section className="alfred-production-chat-decisionCard" aria-label="Alfred is waiting for your answer">
                        <CardBody text={message.text} today={today} />
                        <div className="alfred-production-chat-decisions">
                          <button type="button" disabled={busy} className={buttonClassName({ variant: "primary", size: "sm", className: "is-primary" })} onClick={() => void send({ decision: "confirm", actionId: message.actionId, clientId: `confirm-${message.actionId}` })}>{cardAnswers(message.text).confirm}</button>
                          <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="button" disabled={busy} onClick={() => void send({ decision: "cancel", actionId: message.actionId, clientId: `cancel-${message.actionId}` })}>{cardAnswers(message.text).cancel}</button>
                        </div>
                        {/* "Bolt → Transport?": any other category is one more tap on the same card. */}
                        {cardChoices(choices, message.actionId).map((item) => <button key={item.choice} type="button" disabled={busy} className="alfred-chat-answer-chip mt-2" onClick={() => void send({ choice: item.choice }, item.label)}>{item.label}</button>)}
                      </section>
                    ) : message.budgetOffer?.open ? (
                      <BudgetOfferCard text={message.text} offer={message.budgetOffer} />
                    ) : message.receipts?.some((receipt) => receipt.budget) ? null : <div className="alfred-production-chat-bubble"><MessageText text={message.text} />{(message.cardExpired || (message.actionId && message.actionId !== liveActionId && !cardChoices(choices, message.actionId).length)) && !message.settled ? <p className="alfred-production-chat-notSaved">Not saved</p> : null}</div>}
                    {message.receipts?.length && message.id !== revealing ? <Receipts receipts={message.receipts} live={justSaved.has(message.id)} busy={busy} undone={lineUndone(message, undone)} onUndo={() => (message.receipts!.at(-1)!.budget ? void undoBudget(message.receipts!.at(-1)!, message.id) : void undoPayments(message.receipts!, message.id))} /> : null}
                    <MessageTime at={message.createdAt} />
                    {message.weekly && "card" in message.weekly && message.id !== revealing ? <WeeklyLetterCard card={message.weekly.card} /> : null}
                    {message.chart && message.chart.kind !== "month" && message.id !== revealing ? <ReplyChart chart={message.chart} onAsk={busy ? undefined : (value) => submitText(value)} /> : null}
                    {message.id !== revealing && !newTopic && !busy && cardOptions(message).length ? <AnswerChoices id={threadKey(message)} choices={cardOptions(message)} always={alwaysFor.has(threadKey(message))} onAlways={(on) => switchAlways(message, on)} onChoose={(item) => void send({ choice: item.choice }, item.label, undefined, message)} /> : null}
                  </div>
                </article>
              ) : (
                <article key={threadKey(message)} className="alfred-production-chat-user" data-sending={message.status === "sending"} data-failed={message.status === "failed" || undefined}>
                  {message.channel === "telegram" ? <TelegramBadge /> : null}
                  <div className="alfred-production-chat-userRow"><div>{message.image && message.clientId ? <img className="alfred-production-chat-picture" src={sentImages.current.get(message.clientId) ?? `/api/chat/image/${encodeURIComponent(message.clientId)}`} alt="Picture you sent" /> : <p>{shownUserText(message.text)}</p>}</div><span className="alfred-production-chat-userAvatar" aria-label={name || "You"}>{name.trim().charAt(0).toUpperCase() || "Y"}</span></div>
                  {canRetry(message, index) ? <button type="button" className={buttonClassName({ variant: "ghost", size: "sm", className: "alfred-production-chat-retry" })} onClick={() => { const file = message.clientId ? sentFiles.current.get(message.clientId) : undefined; if (message.image && file) void uploadImage(file, message.clientId ?? undefined); else submitText(message.text, message.clientId ?? undefined); }}>Not sent · <span className="alfred-production-chat-retryPhone">Retry</span><span className="alfred-production-chat-retryWeb">Click to try again</span></button> : <MessageTime at={message.createdAt} />}
                </article>
              )])}
              {handSaved && !busy ? <Receipts receipts={[handSaved.receipt]} live undone={undone.has(handSaved.receipt.transactionId + "hand")} onUndo={() => void undoPayments([handSaved.receipt], "hand")} /> : null}
              {backTo && !busy && (handSaved || justSaved.size > 0) ? <a className="alfred-production-chat-back" href={backTo.href}>{backTo.label}</a> : null}
              {busy ? <div className="alfred-production-chat-thinking" role="status" aria-label={step ? `Alfred is ${step.charAt(0).toLowerCase()}${step.slice(1)}` : "Alfred is thinking"}><AlfredMark size="size-6" /><span aria-hidden="true"><i className="alfred-dot" /><i className="alfred-dot" /><i className="alfred-dot" /></span>{step ? <span key={step} className="alfred-production-chat-step" aria-hidden="true">{step}…</span> : null}</div> : null}
            </div>
          ) : null}
          {historyLoading ? <ChatHistorySkeleton /> : null}
          {error && !empty ? <p className="alfred-production-chat-error" role="alert">{error}</p> : null}
        </div>

        <div className="alfred-production-chat-composeArea">
          {showWelcome ? <div className="alfred-production-chat-welcome">
            <div className="alfred-production-chat-day"><span>Today</span></div>
            <div className="alfred-production-chat-greeting"><AlfredMark size="size-7" /><p>{name.trim() ? `Hi ${name.trim()}, I’m Alfred.` : "Hi, I’m Alfred."} Tell me what you spend, in your own words.</p></div>
          </div> : null}
          {showWelcome ? <div className="alfred-production-chat-starters" role="group" aria-label="Ways to start">{startersFor(profileCurrency ?? ledger?.currency ?? contextLedger?.currency).map((suggestion) => <button key={suggestion.label} type="button" className="alfred-chat-answer-chip" disabled={busy} onClick={() => pickSuggestion(suggestion)}>{suggestion.label}</button>)}</div> : null}
          {showFollowUps && !choices.length && !revealing && last?.checkinAsk ? <CheckinKeepChips onAnswered={refreshThread} /> : null}
          {showFollowUps && !choices.length && !revealing && freshStartAsked(last) ? <FreshStartChips onAnswered={refreshThread} onCatchUp={() => pickSuggestion(CATCH_UP)} /> : null}
          {showFollowUps && !choices.length && !revealing && !last?.checkinAsk && !freshStartAsked(last) ?<div className="alfred-production-chat-followUps" aria-label="Suggested follow-up questions">{followUpsFor(last).map((suggestion) => <button className={buttonClassName({ variant: "secondary", size: "sm" })} key={suggestion.label} type="button" onClick={() => pickSuggestion(suggestion)}>{suggestion.label}</button>)}</div> : null}
          <form key="alfred-composer" className="alfred-production-chat-composer" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); submitText(text); }}>
            <label className="sr-only" htmlFor="alfred-message">Message Alfred</label>
            <div className="alfred-production-chat-composerRow">
              <button className={buttonClassName({ variant: "ghost", size: "icon" })} type="button" disabled={busy || !sendingAllowed} onClick={() => fileRef.current?.click()} aria-label="Attach a screenshot" title="Attach a screenshot"><ChatIcon><path d="M12 5v14M5 12h14" /></ChatIcon></button>
              <textarea ref={inputRef} id="alfred-message" value={text} maxLength={2000} rows={1} placeholder={focusInput && profileCurrency ? exampleHint(profileCurrency) : "Tell Alfred about a payment…"} aria-describedby="alfred-compose-hint" enterKeyHint="send" onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void uploadImage(file); }} />
              <button type="submit" disabled={busy || !sendingAllowed || text.trim().length === 0} aria-label="Send" className={buttonClassName({ variant: "primary", size: "icon", className: "alfred-production-chat-send" })}><span className="sr-only">Send</span><ChatIcon><path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5 21 3Z" /></ChatIcon></button>
            </div>
            <span id="alfred-compose-hint" className="sr-only">Enter to send · Shift + Enter for a new line</span>
          </form>
          {fillMyself && profileCurrency ? <FillItInMyself currency={profileCurrency} today={formToday} onSaved={(saved) => { showHandSaved(saved); invalidateContext(); refreshThread(); }} /> : null}
          {error && empty ? <p className="alfred-production-chat-error" role="alert">{error}</p> : null}
        </div>
      </section>

      <ChatSide context={sessionChanged ? null : contextLedger} />

      <ContextSheet open={statsOpen} onClose={() => setStatsOpen(false)}>
        {contextLedger ? <StatsPanel context={contextLedger} /> : contextError ? <div role="alert"><p>{contextError}</p><button type="button" className={buttonClassName({ variant: "secondary", size: "sm" })} onClick={() => void loadContext()}>Try again</button></div> : <ChatContextSkeleton />}
      </ContextSheet>
      {changing ? <ReasonSheet target={{ bankMessageId: changing.bankMessageId }} direction={changing.direction} current={changing.current} onClose={() => setChanging(null)} onChanged={() => { setChanging(null); refreshThread(); }} /> : null}
    </div>
  );
}


/** When a message was sent, under it on wide screens. */
function MessageTime({ at }: { at: string }) {
  return validTime(at) ? <time className="alfred-production-chat-time" dateTime={at}>{clock.format(new Date(at))}</time> : null;
}

/** An emphasis only; every answer and navigation action uses the same chip. */
/** Scrolls only the conversation, never the page around it, so the message box stays put. */
function centerIn(thread: HTMLElement, card: HTMLElement) {
  thread.scrollTop += card.getBoundingClientRect().top - thread.getBoundingClientRect().top - (thread.clientHeight - card.offsetHeight) / 2;
}

function isSelectedPaymentMessage(message: ThreadMessage, entry: PaymentChatEntry | null): boolean {
  return entry?.state === "ready" && (message.id === entry.message.id || Boolean(message.clientId && message.clientId === entry.message.clientId));
}

function suggestedChoice(item: ChatChoice): boolean {
  return item.choice !== undefined && (/:[rp]$/.test(item.choice) || item.label.startsWith("Yes") || item.label.startsWith("My own"));
}

/** Alfred's words, with "• " lines shown as a real list so each item reads on its own. */
/** A reply appearing a few words at a time. Screen readers get the whole reply at once. */
function RevealText({ text, onTick, onDone }: { text: string; onTick: () => void; onDone: () => void }) {
  const words = useMemo(() => text.split(/(\s+)/), [text]);
  const total = words.filter((word) => word.trim()).length;
  const [shown, setShown] = useState(1);
  const done = useRef(onDone);
  const tick = useRef(onTick);
  useEffect(() => { done.current = onDone; tick.current = onTick; });
  useEffect(() => {
    // A timer, not animation frames: those pause in a hidden tab, which would hold the chart and buttons back.
    const started = performance.now();
    const timer = setInterval(() => {
      const next = revealedWords(total, performance.now() - started);
      setShown(next);
      tick.current();
      if (next >= total) { clearInterval(timer); done.current(); }
    }, 24);
    return () => clearInterval(timer);
  }, [total]);
  let seen = 0;
  const partial = words.filter((word) => (word.trim() ? ++seen <= shown : seen < shown)).join("");
  return <><span className="sr-only">{text}</span><div aria-hidden="true" className="alfred-production-chat-reveal"><MessageText text={partial} /></div></>;
}

function MessageText({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const list = line.startsWith("• ");
    const last = blocks.at(-1);
    if (last && last.list === list) last.lines.push(list ? line.slice(2) : line);
    else blocks.push({ list, lines: [list ? line.slice(2) : line] });
  }
  return <>{blocks.map((block, index) => block.list
    ? <ul key={index} className="alfred-production-chat-list">{block.lines.map((line, item) => <li key={item}>{line}</li>)}</ul>
    : block.lines.join("\n").trim() ? <p key={index}>{block.lines.join("\n").trim()}</p> : null)}</>;
}

/** Tap-to-answer chips under Alfred's question about a bank payment. */
/** The taps that belong to one open card, such as "Another category" beside "Bolt → Transport?". */
function cardChoices(choices: ChatChoice[][], actionId: string): Extract<ChatChoice, { choice: string }>[] {
  return choices.flat().filter((item): item is Extract<ChatChoice, { choice: string }> => item.choice !== undefined && item.choice.startsWith(`m:${actionId}:`));
}

function AnswerChoices({ id, choices, always, onAlways, onChoose }: { id: string; choices: ChatChoice[][]; always: boolean; onAlways: (on: boolean) => void; onChoose: (item: Extract<ChatChoice, { choice: string }>) => void }) {
  const items = choices.flat();
  const payee = items.find((item) => item.choice !== undefined && item.remember)?.remember;
  return (
    <div className="alfred-chat-answers" role="group" aria-label="Answer Alfred's question">
      <div className="alfred-chat-answers-chips">
        {items.map((item, index) => item.href !== undefined
          ? <Link key={`${item.href}:${index}`} className="alfred-chat-answer-chip" href={item.href}>{item.label} <span aria-hidden="true">↗</span></Link>
          : <button key={`${item.choice}:${index}`} className="alfred-chat-answer-chip" type="button" data-kind={suggestedChoice(item) ? "suggested" : undefined} onClick={() => onChoose(item)}>{item.label}</button>)}
      </div>
      {payee ? (
        <div className="alfred-chat-remember">
          <span id={`${id}:remember-title`} className="alfred-chat-remember-title">Always for {payee}</span>
          <span id={`${id}:remember-detail`} className="alfred-chat-remember-detail">Next time, no question</span>
          <button type="button" role="switch" aria-checked={always} aria-labelledby={`${id}:remember-title`} aria-describedby={`${id}:remember-detail`} className="alfred-chat-remember-switch" onClick={() => onAlways(!always)}><span aria-hidden="true" /></button>
        </div>
      ) : null}
    </div>
  );
}



function ChatIcon({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

function ContextSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; node.showModal(); }
    else if (!open && node.open) { node.close(); previousFocus.current?.focus({ preventScroll: true }); }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const node = dialog.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (node?.open) node.close();
      previousFocus.current?.focus({ preventScroll: true });
    };
  }, [open]);
  return <dialog ref={dialog} id="alfred-production-chat-contextSheet" className="alfred-production-chat-contextSheet" aria-labelledby="alfred-production-chat-contextTitle" onCancel={(event) => { event.preventDefault(); onClose(); }} onClose={() => { previousFocus.current?.focus({ preventScroll: true }); if (open) onClose(); }} onClick={(event) => {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
  }} onKeyDown={(event) => {
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]')].filter((node) => node.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
  }}><header><div><h2 id="alfred-production-chat-contextTitle">Conversation context</h2><p>Your recorded activity, alongside Chat</p></div><button className={buttonClassName({ variant: "secondary", size: "icon" })} type="button" aria-label="Close context" onClick={onClose} autoFocus><ChatIcon><path d="m6 6 12 12M6 18 18 6" /></ChatIcon></button></header><div className="alfred-production-chat-contextSheetBody">{children}</div><footer><button className={buttonClassName({ variant: "ghost", size: "sm" })} type="button" onClick={onClose}>Back to chat <span aria-hidden="true">↗</span></button></footer></dialog>;
}

function TelegramBadge() {
  return (
    <span className="alfred-production-chat-telegram">
      <svg viewBox="0 0 24 24" className="size-3" fill="currentColor" aria-hidden="true">
        <path d="M21.9 4.3 18.7 19.5c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.9 8.9-8c.4-.3-.1-.5-.6-.2l-11 6.9-4.7-1.5c-1-.3-1-1 .2-1.5L20.5 3c.9-.3 1.6.2 1.4 1.3z" />
      </svg>
      Telegram
    </span>
  );
}

/** Scales a photo down before upload so it stays well under the server's body limit. */
/** A JPEG no wider or taller than `edge`, or the file as it came when the browser can't draw it. */
async function shrinkImage(file: File, edge: number, quality: number): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return blob ?? file;
  } catch {
    // A browser that can't draw it sends it as it is; the server says which kinds it reads.
    return file;
  }
}

type ThreadRefreshPayload = { messages: ServerMessage[]; choices?: ChatChoice[][]; paymentEntry?: PaymentChatEntry | null; part?: ChatReadProgress["part"] };
export type ChatReadProgress = { part: "payment" | "history" | "choices" | "thread"; state: "loading" | "ready" | "error"; text?: string; sessionChanged?: boolean };

/** Component-local fresh reads; late requests and other owners never publish history or answers. */
export function createOwnedChatThreadRefresh(ownerId: string, publish: (payload: ThreadRefreshPayload) => void, request: typeof fetch = fetch, paymentTarget?: string | null, options: { progressive?: boolean; onProgress?: (progress: ChatReadProgress) => void; timeoutMs?: number } = {}) {
  let active = true;
  let sequence = 0;
  let current: AbortController | null = null;
  const cancel = () => { sequence += 1; current?.abort(); current = null; };
  return {
    activate() { active = true; },
    cancel,
    dispose() { active = false; cancel(); },
    async refresh() {
      if (!active) return;
      cancel();
      const version = sequence, controller = new AbortController();
      current = controller;
      const target = paymentLinkId(paymentTarget);
      const valid = () => active && !controller.signal.aborted && sequence === version;
      let sourceVersion: string | undefined;
      // Older responses omit this hint, so they retain the independent choices read.
      let choicesNeeded = true;
      const read = async (part: ChatReadProgress["part"]): Promise<boolean> => {
        const child = new AbortController(), abort = () => child.abort();
        controller.signal.addEventListener("abort", abort, { once: true });
        if (valid()) options.onProgress?.({ part, state: "loading" });
        try {
          const parameters = new URLSearchParams();
          if (target && part !== "history") parameters.set("payment", target);
          if (part !== "thread") parameters.set("part", part);
          const url = `/api/chat${parameters.size ? `?${parameters}` : ""}`;
          const result = await chatReadDeadline((async () => {
            const response = await request(url, { cache: "no-store", credentials: "same-origin", signal: child.signal });
            return { response, payload: await response.json() as { ok?: boolean; ownerId?: string; messages?: ServerMessage[]; choices?: ChatChoice[][]; paymentEntry?: PaymentChatEntry | null; choiceTarget?: string | null; sourceVersion?: string | null; choicesUnavailable?: boolean; choicesNeeded?: boolean } };
          })(), options.timeoutMs ?? 10_000, controller.signal, () => child.abort());
          if (!valid()) return false;
          const { response, payload } = result;
          if (payload.ownerId && payload.ownerId !== ownerId) {
            options.onProgress?.({ part, state: "error", text: "Your session changed. Reload this page to continue.", sessionChanged: true });
            controller.abort();
            return false;
          }
          if (!response.ok || payload.ok !== true || payload.ownerId !== ownerId || !Array.isArray(payload.messages)) throw new Error("The conversation could not be read.");
          if (payload.paymentEntry?.state === "ready" && payload.paymentEntry.bankMessageId !== target) throw new Error("The payment changed.");
          if (part === "payment") {
            if (payload.paymentEntry?.state !== "ready") {
              publish({ messages: [], paymentEntry: { state: "unavailable" } });
              throw new Error("The payment is unavailable.");
            }
            sourceVersion = payload.paymentEntry.sourceVersion;
          }
          if (part === "choices" && (payload.choicesUnavailable || target && (payload.choiceTarget !== target || sourceVersion !== undefined && payload.sourceVersion !== sourceVersion))) throw new Error("The payment choices changed.");
          const clearChoices = part === "history" && !target && payload.choicesNeeded === false;
          if (clearChoices) choicesNeeded = false;
          publish({ messages: payload.messages, ...(part === "thread" ? { choices: payload.choices ?? [] } : payload.choices !== undefined ? { choices: payload.choices } : {}), ...(clearChoices ? { choices: [] } : {}), ...(payload.paymentEntry !== undefined ? { paymentEntry: payload.paymentEntry } : {}), ...(options.progressive ? { part } : {}) });
          options.onProgress?.({ part, state: "ready" });
          return true;
        } catch {
          if (valid()) options.onProgress?.({ part, state: "error", text: part === "payment" ? "I couldn't open this payment. Try again." : part === "choices" ? "The answer choices couldn't load. You can type your reply or try again." : "Your conversation couldn't load. Please try again." });
          return false;
        } finally { controller.signal.removeEventListener("abort", abort); }
      };
      try {
        if (!options.progressive) await read("thread");
        else {
          const history = read("history");
          const first = target ? read("payment") : history;
          await Promise.all([history, first.then(ready => {
            if (!ready || !valid()) return false;
            if (choicesNeeded) return read("choices");
            options.onProgress?.({ part: "choices", state: "ready" });
            return true;
          })]);
        }
      } finally { if (current === controller) current = null; }
    },
  };
}

function serverMessage(message: ServerMessage): ThreadMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    channel: message.channel,
    createdAt: message.createdAt,
    clientId: message.clientId,
    status: "sent",
    chart: message.chart ?? null,
    paymentNotice: message.paymentNotice,
    newTopic: message.newTopic,
    ...(message.receipts?.length ? { receipts: message.receipts } : {}),
    ...(message.receiptsGone ? { receiptsGone: true } : {}),
    ...(message.image ? { image: true as const } : {}),
    ...(message.budgetOffer ? { budgetOffer: message.budgetOffer } : {}),
    ...(message.checkinAsk ? { checkinAsk: message.checkinAsk } : {}),
    ...(message.weekly ? { weekly: message.weekly } : {}),
    ...(message.announcement ? { announcement: message.announcement } : {}),
    ...(message.milestone ? { milestone: message.milestone } : {}),
    ...(message.teamAnnouncement ? { teamAnnouncement: message.teamAnnouncement } : {}),
    ...(message.setupGuide ? { setupGuide: message.setupGuide } : {}),
    ...(message.moved ? { moved: message.moved } : {}),
    ...(message.notice ? { notice: message.notice } : {}),
    // Always set, so a newer read of a card that no longer waits takes its buttons away.
    choices: message.choices,
    ...(message.actionId ? { actionId: message.actionId } : {}),
    ...(message.cardExpired ? { cardExpired: true } : {}),
  };
}

/** A single payment waiting on Confirm: its category's icon, the amount, what it was, and the day. Any other card keeps its words. */
function CardBody({ text, today }: { text: string; today: string }) {
  const look = useCategoryLook();
  const card = readLogCard(text);
  if (!card) return <MessageText text={text} />;
  const { tone, icon } = look(card.category, card.kind === "in" ? "income" : "expense");
  return (
    <div className="alfred-production-chat-logCard">
      <p>{card.question}</p>
      <span className="alfred-production-chat-logIcon" style={toneStyle(tone) as CSSProperties} aria-hidden="true"><Icon name={icon} /></span>
      <strong>{card.amount}</strong>
      <span>{card.description ? `${card.description} · ${card.category}` : card.category}</span>
      <span className="alfred-production-chat-logDay" suppressHydrationWarning>{dayName(card.date, today)}</span>
    </div>
  );
}

/** Alfred's budget suggestion: Set it saves that budget in one tap; Not now puts the offer away for 30 days. */
export function BudgetOfferCard({ text, offer }: { text: string; offer: NonNullable<ThreadMessage["budgetOffer"]> }) {
  const [state, setState] = useState<"open" | "busy" | "set" | "declined" | "failed">("open");
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const set = async () => {
    setState("busy");
    setState(await setOfferedBudget(offer.category, offer.minor, month) ? "set" : "failed");
  };
  const notNow = async () => {
    setState("busy");
    setState(await dismissOffer(offer.category) ? "declined" : "failed");
  };
  if (state === "set") return <div className="alfred-production-chat-bubble"><MessageText text={text} /><p className="alfred-production-chat-offerSet">Budget set</p></div>;
  if (state === "declined") return <div className="alfred-production-chat-bubble"><MessageText text={text} /></div>;
  return (
    <section className="alfred-production-chat-decisionCard" aria-label="Alfred is suggesting a budget">
      <MessageText text={text} />
      <div className="alfred-production-chat-decisions">
        <button type="button" disabled={state === "busy"} className={buttonClassName({ variant: "primary", size: "sm", className: "is-primary" })} onClick={() => void set()}>Set it</button>
        <button type="button" disabled={state === "busy"} className={buttonClassName({ variant: "secondary", size: "sm" })} onClick={() => void notNow()}>Not now</button>
      </div>
      {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That couldn’t be saved. Try again.</p> : null}
    </section>
  );
}

/** Yes or No to Alfred asking whether today's later check-ins should still come. No model call: the app answers. */
const freshStartAsked = (message: ThreadMessage | undefined) => Boolean(message?.weekly && "fresh" in message.weekly);

/** A card from the last two minutes plays its motion; an older one sits still. */
const justArrived = (createdAt: string) => Date.now() - Date.parse(createdAt) < 120_000;

/** "Catch up on this week" starts the sentence for them to finish. */
const CATCH_UP: Suggestion = { label: "Catch up on this week", text: "This week I spent ", fill: true };

/** The Sunday letter's card: the week at a glance. */
export function WeeklyLetterCard({ card }: { card: WeeklyLetterCardData }) {
  return (
    <section className="alfred-production-chat-weekly" aria-label={card.weekOf}>
      <p className="alfred-production-chat-weeklyWeek">{card.weekOf}</p>
      <h3>{card.title}</h3>
      <dl>
        {card.rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
      </dl>
    </section>
  );
}

/** Under the letter of a quiet week: start fresh tomorrow, or catch up on this one. */
function FreshStartChips({ onAnswered, onCatchUp }: { onAnswered: () => void; onCatchUp: () => void }) {
  const [state, setState] = useState<"open" | "busy" | "failed">("open");
  const yes = async () => {
    setState("busy");
    try {
      const response = await fetch("/api/checkins", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer: "fresh" }) });
      if (!response.ok) throw new Error("not saved");
      setState("open");
      onAnswered();
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="alfred-production-chat-followUps" role="group" aria-label="Start fresh tomorrow?">
      <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="button" disabled={state === "busy"} onClick={() => void yes()}>Yes, start Monday</button>
      <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="button" disabled={state === "busy"} onClick={onCatchUp}>{CATCH_UP.label}</button>
      {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That couldn’t be saved. Try again.</p> : null}
    </div>
  );
}

function CheckinKeepChips({ onAnswered }: { onAnswered: () => void }) {
  const [state, setState] = useState<"open" | "busy" | "failed">("open");
  const answer = async (keep: boolean) => {
    setState("busy");
    try {
      const response = await fetch("/api/checkins", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer: keep ? "keep" : "skip" }) });
      if (!response.ok) throw new Error("not saved");
      setState("open");
      onAnswered();
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="alfred-production-chat-followUps" role="group" aria-label="Keep today's check-ins?">
      <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="button" disabled={state === "busy"} onClick={() => void answer(true)}>Yes</button>
      <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="button" disabled={state === "busy"} onClick={() => void answer(false)}>No, skip today</button>
      {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That couldn’t be saved. Try again.</p> : null}
    </div>
  );
}
