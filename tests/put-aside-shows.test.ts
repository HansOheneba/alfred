import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/components/form-kit", async (original) => ({
  ...await original<typeof import("@/app/components/form-kit")>(),
  Page: (props: { children: ReactNode }) => createElement("div", null, props.children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }), usePathname: () => "/activity", useSearchParams: () => new URLSearchParams() }));

import { ActivityScreen, Detail } from "@/app/activity/activity";
import { HomeScreen } from "@/app/dashboard/home";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import type { Voice } from "@/lib/ai/voice";
import { handleAction } from "@/lib/finance/action-router";
import { decidePending } from "@/lib/finance/pending";
import type { LedgerRow } from "@/lib/finance/analytics";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { formatSaved } from "@/lib/telegram/messages";
import { NOW, profile } from "./helpers";

const saved: LedgerRow = { id: "7a1b2c3d-9191-4191-8191-000000000001", date: "2026-12-03", type: "expense", minor: 4000, amount: "40.00", currency: "GHS", category: "Savings", description: "QA r16 savings", paymentMethod: "" };
const lunch: LedgerRow = { ...saved, id: "7a1b2c3d-9191-4191-8191-000000000002", minor: 1500, amount: "15.00", category: "Food", description: "Lunch" };
const page = (rows: LedgerRow[]) => ({ rows, total: rows.length, nextCursor: null, version: "v", queryKey: "k", categories: ["Food", "Savings"], methods: [] });
const SPENDING_WORDS = /expense|spending|spent/i;

/** The markup of the element that holds `text`'s row: the nearest list item or button around it. */
function rowsWith(markup: string, text: string): string[] {
  return [...markup.matchAll(/<(li|button)\b[^>]*>(?:(?!<\/?\1\b)[\s\S])*?<\/\1>/g)].map((match) => match[0]).filter((row) => row.includes(text));
}

describe("money put into Savings in Activity", () => {
  const markup = renderToStaticMarkup(createElement(ActivityScreen, { currency: "GHS", today: "2026-12-03", month: { income: 0, spent: 1500 }, firstPage: page([saved, lunch]) }));

  it("says Not spending on the phone row and the web row, with no minus sign", () => {
    const rows = rowsWith(markup, "QA r16 savings");
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(row).toContain("Not spending");
      expect(row).not.toContain("−GHS 40.00");
    }
    // The web table uses Home's web pill; the phone row stacks Home's small label under the amount.
    expect(markup).toContain('<span class="not-spending">Not spending</span>');
    expect(markup).toMatch(/<span class="amt saved">GHS 40\.00<small>Not spending<\/small><\/span>/);
  });

  it("leaves real spending as it was, and keeps the savings out of Money out", () => {
    const rows = rowsWith(markup, "Lunch");
    for (const row of rows) {
      expect(row).not.toContain("Not spending");
      expect(row).toContain("−GHS 15.00");
    }
    expect(markup).toContain('<b class="out">−GHS 15</b>');
    expect(markup).toContain("Money out</small><b class=\"out\">−GHS 15.00</b>");
  });

  it("says Not spending on its detail sheet, phone and web", () => {
    for (const web of [false, true]) {
      const detail = renderToStaticMarkup(createElement(Detail, { row: saved, today: "2026-12-03", web, onClose: () => {}, onEdit: () => {}, onDeleted: () => {} }));
      expect(detail).toContain("Not spending");
      expect(detail).not.toContain("−GHS 40.00");
    }
  });
});

describe("money put into Savings on Home", () => {
  it("still says Not spending, phone and web", () => {
    const markup = renderToStaticMarkup(createElement(HomeScreen, { name: "Kasia", currency: "GHS", today: "2026-12-03", monthly: [{ month: "2026-12", income: 0, spent: 1500 }], monthCategories: {}, budgets: [], recent: [saved, lunch], hasPayments: true }));
    expect(markup).toContain('<span class="not-spending">Not spending</span>GHS 40.00');
    expect(markup).toContain('<span class="amt saved">GHS 40.00<small>Not spending</small></span>');
    expect(markup).toContain("−GHS 15.00");
  });
});

describe("the chat reply for money put into Savings", () => {
  // "savings" is never read by the rules, so the model reads it (mocked). The card and the saved line are never
  // reworded, so a voice that would call it an expense never gets the chance.
  for (const worded of ["Done. GH₵40.00 is in as an expense under Savings.", "Done. GH₵40.00 put aside in Savings."]) {
    it(`never calls it an expense or spending on the card or once confirmed, with a voice that says: "${worded}"`, async () => {
      const store = new MemoryFinanceStore();
      let id = 0;
      const interpret = vi.fn(async () => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "40.00", currency: "GHS", category: "Savings", description: "QA r16 savings", date: null, payment_method: null, notes: null }] }) as InterpretedAction);
      const voice = vi.fn<Voice>(async () => worded);
      const deps: StudioDeps = {
        settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
          supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
          authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
        store, messages: new MemoryMessageLog(), now: () => new Date("2026-12-03T10:00:00.000Z"), interpret, voice,
        createId: () => `7a1b2c3d-9191-4191-8191-${String(++id).padStart(12, "0")}`,
        createActionId: () => `card-${++id}`,
      };
      const active = async () => (await store.listTransactions("42")).filter((row) => row.status === "active");
      const card = await handleProfileTurn(profile(42), { text: "QA r16 savings 40", clientId: "6f0a3c2e-6161-4161-8161-000000000016" }, deps);
      expect(card.actionId).toBeTruthy();
      expect(card.text).toMatch(/^Save this\?\nPut aside: GH₵40\.00 · Savings/);
      expect(card.text).not.toMatch(SPENDING_WORDS);
      expect(await active()).toEqual([]);
      const reply = await handleProfileTurn(profile(42), { decision: "confirm", actionId: card.actionId!, clientId: "6f0a3c2e-6161-4161-8161-000000000017" }, deps);
      expect(await active()).toMatchObject([{ category: "Savings", amount: "40.00" }]);
      expect(voice).not.toHaveBeenCalled();
      expect(reply.text).toMatch(/put aside/i);
      expect(reply.text).not.toMatch(SPENDING_WORDS);
    });
  }

  it("never calls it an expense in the saved line, the list line, or the Save this? card", async () => {
    const store = new MemoryFinanceStore();
    const action = (date: string) => ({ type: "create_transaction" as const, explicit: true, transactions: [{ transaction_type: "expense" as const, amount: "40.00", currency: "GHS", category: "Savings", description: "QA r16 savings", date, payment_method: "", notes: "" }] });
    const ctx = (confirm: "auto" | "always", n: number) => ({ profile: profile(42), store, now: NOW, updateId: n, chatId: 100, confirmTransactions: confirm, pendingTtlMs: 60_000, createId: () => `3f2a1c4e-1111-4111-8111-00000000001${n}`, createActionId: () => `actionid${n}` });
    // Every log shows the Save this? card first, whatever the confirm setting; Confirm gives the saved line.
    const card = await handleAction(action("2026-10-11"), ctx("auto", 1));
    expect(card.kind).toBe("confirm");
    const cardText = "text" in card ? card.text : "";
    expect(cardText).toContain("Put aside");
    expect(cardText).not.toMatch(SPENDING_WORDS);
    const done = await decidePending({ decision: "confirm", actionId: "actionId" in card ? card.actionId : "", chatId: "100" }, ctx("auto", 1));
    expect(done.text).toContain("Put aside");
    expect(done.text).not.toMatch(SPENDING_WORDS);
    const record = { transactionId: "t", userId: "42", type: "expense" as const, amount: "40.00", currency: "GHS", category: "Savings", description: "QA r16 savings", transactionDate: "2026-10-11", paymentMethod: "", notes: "", status: "active" as const, sourceUpdateId: "u", createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), rowNumber: 2 };
    const two = formatSaved([record, { ...record, transactionId: "u", category: "Investment" }], "2026-10-11");
    expect(two).not.toMatch(SPENDING_WORDS);
    expect(formatSaved([{ ...record, category: "Food" }], "2026-10-11")).toContain("Expense");
  });
});
