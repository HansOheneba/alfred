import { backFrom } from "@/lib/web/tell-alfred";
import { suggestionText } from "@/lib/finance/budget-offer";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { ChatDraftProvider } from "@/app/chat/chat-draft";
import { ChatPanel } from "@/app/chat/chat-panel";
import { ChatShell } from "@/app/chat/chat-shell";
import type { ChatChoice } from "@/lib/accounts/chat-choices";
import type { ThreadMessage } from "@/lib/accounts/thread";
import type { LedgerRow } from "@/lib/finance/analytics";
import type { Ledger, LedgerBudget } from "@/lib/web/ledger";
import { helpText } from "@/lib/telegram/messages";
import { weeklyLetter, type WeeklyLetter } from "@/lib/reminders/comeback";
import { ANNOUNCEMENTS } from "@/lib/announcements/catalog";

const message = (id: string, role: ThreadMessage["role"], text: string, createdAt: string, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ id, role, text, channel: "web", createdAt, clientId: null, ...extra });
const row = (id: string, date: string, type: LedgerRow["type"], minor: number, category: string, description: string): LedgerRow =>
  ({ id, date, type, minor, amount: (minor / 100).toFixed(2), currency: "GHS", category, description, paymentMethod: "" });
const budget = (category: string, spent: number, limit: number): LedgerBudget =>
  ({ budgetId: category, period: "2026-11", category, amount: (limit / 100).toFixed(2), currency: "GHS", spentMinor: spent, budgetMinor: limit, remainingMinor: limit - spent });

const ledger: Ledger = {
  today: "2026-11-29", currency: "GHS",
  rows: [row("1", "2026-11-01", "income", 840000, "Salary", "Salary"), row("2", "2026-11-03", "expense", 220000, "Rent & home", "Rent"), row("3", "2026-11-10", "expense", 148000, "Groceries", "Melcom"), row("4", "2026-11-20", "expense", 41000, "Eating out", "Chop Bar Osu"), row("5", "2026-11-29", "expense", 103000, "Transport", "Bolt")],
  budgets: [budget("Eating out", 41400, 45000), budget("Groceries", 148000, 200000)],
  goals: [], insights: [], owed: [], owe: [],
  bank: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: [], balances: [] },
};

const letterMessages = (letter: WeeklyLetter): ThreadMessage[] => [
  message("w1", "assistant", letter.intro, "2026-12-13T19:00:00.000Z", { weekly: { card: letter.card } }),
  ...(letter.followUp ? [message("w2", "assistant", letter.followUp, "2026-12-13T19:00:01.000Z", { weekly: { fresh: true } })] : []),
];

export default function AlfredStudy({ searchParams }: { searchParams: Promise<{ state?: string; currency?: string; from?: string; say?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string; currency?: string; from?: string; say?: string }> }) {
  const { state, currency: asked, from, say } = await searchParams;
  await connection();
  const currency = asked && /^[A-Z]{3}$/.test(asked) ? asked : "GHS";
  const month: Ledger = state === "new" ? { ...ledger, currency, rows: [], budgets: [] }
    : { ...ledger, currency, rows: ledger.rows.map((item) => ({ ...item, currency })), budgets: ledger.budgets.map((item) => ({ ...item, currency })) };
  const payChoice = (label: string, index: number): ChatChoice => ({ label, choice: `b:7a1b2c3d-4444-4444-8444-000000000001:c${index}`, remember: "Kofi Chop Bar" });
  const choices: ChatChoice[][] = state === "problems" ? [[{ label: "GHS 30", choice: "amount:30" }, { label: "GHS 300", choice: "amount:300" }]]
    : state === "remember" ? [[payChoice("Eating out", 0), payChoice("Groceries", 1), payChoice("Transport", 2), payChoice("Something else", 3)]] : [];
  const receipt = (transactionId: string, item: string, amount: string, category: string) => ({ transactionId, item, amount, currency: "GHS", category, date: "2026-11-29" });
  const messages = state === "help" ? [
    message("h1", "user", "What can you do?", "2026-11-29T09:12:00.000Z"),
    message("h2", "assistant", helpText({ currency }), "2026-11-29T09:12:20.000Z"),
  ] : state === "new" ? [] : state === "saved" ? [
    message("s1", "user", "yam 14", "2026-11-29T08:02:00.000Z"),
    message("s2", "assistant", "Recorded: GHS 14.00 — Food\nToday · Expense\n\nYour spending for the month is now GHS 5,134.00.", "2026-11-29T08:02:05.000Z", { receipts: [receipt("r1", "Yam", "14.00", "Food")] }),
    message("s3", "user", "okada 7", "2026-11-29T08:30:00.000Z"),
    message("s4", "assistant", "Recorded: GHS 7.00 — Transport\nToday · Expense\n\nYour spending for the month is now GHS 5,141.00.", new Date().toISOString(), { receipts: [receipt("r2", "Okada", "7.00", "Transport")] }),
  ] : state === "budget" ? [
    message("b1", "user", "Budget 300 for food this month", "2026-11-29T08:02:00.000Z"),
    message("b2", "assistant", "Food budget set to GH₵300 for November.", "2026-11-29T08:02:02.000Z", { receipts: [{ transactionId: "b-food", item: "Food budget set to GH₵300 for November", amount: "300.00", currency: "GHS", category: "Food", date: "2026-11", budget: { period: "2026-11", previous: null } }] }),
  ] : state === "suggest" ? [
    message("g1", "user", "lunch 45", "2026-11-29T08:02:00.000Z"),
    message("g2", "assistant", "Recorded: GHS 45.00 — Food\nToday · Expense", "2026-11-29T08:02:02.000Z"),
    message("g3", "assistant", suggestionText("Food", 350_000, currency, 85_000), "2026-11-29T08:02:05.000Z", { budgetOffer: { category: "Food", minor: 350_000, currency, open: true } }),
  ] : state === "week" || state === "busy-week" ? letterMessages(weeklyLetter({
    sunday: "2026-12-13", currency, logged: state === "week" ? 0 : 12, daysCheckedIn: 23, leftMinor: 124_000,
    comingUp: { name: "Rent", minor: 90_000, currency, date: "2027-01-01" },
  })) : state === "something-new" ? [
    message("n1", "user", "bolt 48", "2026-11-29T08:02:00.000Z"),
    message("n2", "assistant", "Recorded: GHS 48.00 — Transport\nToday · Expense", "2026-11-29T08:02:02.000Z"),
    message("n3", "assistant", ANNOUNCEMENTS["balance-texts"].chat, "2026-11-29T09:12:00.000Z", { announcement: { id: "balance-texts", open: true } }),
  ] : state === "confirm" ? [
    message("c1", "user", "delete the okada one", "2026-11-29T08:02:00.000Z"),
    message("c2", "assistant", "Remove Okada (GH₵7.00, 29 Nov 2026)?\nThis removes it from your records and totals.", "2026-11-29T08:02:02.000Z", { actionId: "study-confirm" }),
  ] : state === "log" ? [
    message("l1", "user", "dinner 60", "2026-11-29T08:02:00.000Z"),
    message("l2", "assistant", "Save this?\nSpent: GH₵60.00 · Food · Dinner · 29 Nov 2026", "2026-11-29T08:02:02.000Z", { actionId: "study-log" }),
  ] : state === "remember" ? [
    message("q1", "assistant", "GHS 45.00 went to Kofi Chop Bar · Thu 12:40 PM. What was it for?", "2026-11-29T09:12:00.000Z"),
  ] : state === "month" ? [
    message("h1", "user", "How's my month looking?", "2026-12-07T12:54:00.000Z"),
    message("h2", "assistant", "Your money (1 to 7 Dec 2026)", "2026-12-07T12:54:05.000Z", { chart: { kind: "month", currency: "GHS", title: "December", span: "1 – 7 Dec", inMinor: 61100, outMinor: 408342, rows: [
      { label: "Shopping", category: "Shopping", minor: 250000, ask: "Show my Shopping payments from 1 Dec to 7 Dec", budget: { spentMinor: 250000, budgetMinor: 200000 } },
      { label: "Other", category: "Money out", minor: 142042, ask: "Show my Money out payments from 1 Dec to 7 Dec" },
      { label: "Food", category: "Food", minor: 14000, ask: "Show my Food payments from 1 Dec to 7 Dec", budget: { spentMinor: 14000, budgetMinor: 80000 } },
      { label: "Fitness", category: "Fitness", minor: 2000, ask: "Show my Fitness payments from 1 Dec to 7 Dec" },
      { label: "Fees", category: "Fees", minor: 300, ask: "Show my Fees payments from 1 Dec to 7 Dec" },
    ] } }),
  ] : state === "texts" ? [
    message("t1", "assistant", "GH₵51.00 out of Hubtel.", "2026-11-29T19:27:00.000Z", { clientId: "bank_notice_t1", paymentNotice: { bankMessageId: "11111111-1111-4111-8111-000000000001", requiresPurpose: false }, notice: { source: "hubtel", direction: "out", amount: "51.00", currency: "GHS", party: "Hubtel", at: "2026-11-29T19:27:00.000Z" }, receipts: [{ transactionId: "t1", item: "Out of Hubtel", amount: "51.00", currency: "GHS", category: "Transport", date: "2026-11-29" }] }),
    message("t2", "assistant", "GH₵329.58 to Bolt DI.", "2026-11-30T08:07:00.000Z", { clientId: "bank_notice_t2", paymentNotice: { bankMessageId: "11111111-1111-4111-8111-000000000002", requiresPurpose: false }, notice: { source: "absa", direction: "out", amount: "329.58", currency: "GHS", party: "Bolt DI", at: "2026-11-30T08:07:00.000Z", pending: true } }),
    message("t3", "assistant", "GH₵1,000.00 came in.", "2026-11-30T10:35:00.000Z", { clientId: "bank_notice_t3", paymentNotice: { bankMessageId: "11111111-1111-4111-8111-000000000003", requiresPurpose: false }, notice: { source: "absa", direction: "in", amount: "1000.00", currency: "GHS", party: null, at: "2026-11-30T10:35:00.000Z", pending: true } }),
    message("t4", "assistant", "Moved GH₵200.00 from MoMo to Absa · Transfer between your accounts.", "2026-11-30T11:00:00.000Z", { clientId: "bank_notice_t4", paymentNotice: { bankMessageId: "11111111-1111-4111-8111-000000000004", requiresPurpose: false }, notice: { source: "momo", direction: "out", amount: "200.00", currency: "GHS", party: null, at: "2026-11-30T11:00:00.000Z", between: true }, moved: { amount: "200.00", currency: "GHS", from: { name: "MoMo", source: "momo" }, to: { name: "Absa", source: "absa" }, fee: "1.00" } }),
  ] : state === "problems" ? [
    message("p1", "user", "kenkey 300", "2026-11-29T18:40:00.000Z"),
    message("p2", "assistant", "Was that GHS 300 or GHS 30?", "2026-11-29T18:40:20.000Z"),
    message("p3", "user", "bolt home 52", "2026-11-29T18:42:00.000Z", { clientId: "study-failed", status: "failed" }),
  ] : [
    message("m1", "user", "bolt 48 and lunch at chop bar 96", "2026-11-29T09:12:00.000Z"),
    message("m2", "assistant", "Got it. I logged these two from MoMo:\n• Bolt, Transport, GHS 48.00\n• Chop Bar Osu, Eating out, GHS 96.00", "2026-11-29T09:12:30.000Z"),
    message("m3", "user", "how much have I spent on food this month?", "2026-11-29T18:40:00.000Z"),
    message("m4", "assistant", "GHS 1,890 on food so far. Groceries are most of it.", "2026-11-29T18:41:00.000Z", { chart: { kind: "categories", currency: "GHS", items: [{ label: "Groceries", minor: 148000 }, { label: "Eating out", minor: 41000 }] } }),
  ];
  return (
    <ChatDraftProvider>
      <ChatShell name="Ama">
        <ChatPanel ownerId="study" name="Ama" currency={currency} justSavedIds={state === "saved" ? ["s4"] : []} sayOnOpen={say ?? ""} initialMessages={messages} initialChoices={choices} ledger={month} financialsEmpty={false} today="2026-11-29" fillMyself={backFrom(from) !== null} backTo={backFrom(from)} focusInput={backFrom(from) !== null} />
      </ChatShell>
    </ChatDraftProvider>
  );
}
