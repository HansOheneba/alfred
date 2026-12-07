import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { MonthCardView } from "@/app/chat/month-card";
import { voiceDelivery } from "@/lib/ai/voice";
import { monthCard } from "@/lib/finance/month-card";
import type { BudgetRecord, TransactionRecord } from "@/lib/finance/types";
import { expense, profile } from "./helpers";

let row = 0;
const spend = (date: string, amount: string, category: string, type: "expense" | "income" = "expense"): TransactionRecord => {
  row += 1;
  return { ...expense({ transactionDate: date, amount, category, description: category }), type, transactionId: `id-${row}`, rowNumber: row };
};
const budget = (category: string, amount: string): BudgetRecord => ({ budgetId: category, userId: "42", period: "2026-12", category, amount, currency: "GHS", createdAt: "2026-11-20T00:00:00Z", updatedAt: "", rowNumber: 1 });

const expenses = [spend("2026-12-02", "2500.00", "Shopping"), spend("2026-12-03", "1420.42", "Money out"), spend("2026-12-04", "140.00", "Food"), spend("2026-12-05", "3.00", "Fees")];
const income = [spend("2026-12-01", "611.00", "Salary", "income")];
const card = monthCard({
  range: { start: "2026-12-01", end: "2026-12-31" }, today: "2026-12-07", currency: "GHS", income, expenses,
  transactions: [...expenses, ...income], budgets: [budget("Shopping", "2000.00"), budget("Food", "800.00")], timeZone: "UTC",
});

describe("the month card", () => {
  it("totals in and out, names the month and the days so far", () => {
    expect(card).toMatchObject({ kind: "month", title: "December", span: "1 – 7 Dec", inMinor: 61100, outMinor: 406342 });
  });

  it("lists categories biggest first, with their budgets, and calls text payments with no category Other", () => {
    expect(card.rows.map((item) => [item.label, item.minor, item.budget?.budgetMinor])).toEqual([["Shopping", 250000, 200000], ["Other", 142042, undefined], ["Food", 14000, 80000], ["Fees", 300, undefined]]);
    expect(card.rows[1].ask).toBe("Show my Money out payments from 1 Dec to 7 Dec");
  });

  it("leads with what went out, never what's left, and shows a category over budget in red", () => {
    const html = renderToStaticMarkup(createElement(MonthCardView, { card }));
    expect(html).toContain("<small>Out</small><strong>GHS 4,063.42</strong>");
    expect(html).toContain("GHS 611.00 in</span>");
    expect(html).not.toMatch(/Left|3,452\.42/);
    expect(html).toContain('<small class="over">GHS 500.00 over</small>');
    expect(html).toContain("of GHS 800.00");
  });

  it("is the whole answer: the facts behind it are never reworded by the model", async () => {
    const voice = vi.fn(async () => "reworded");
    const delivery = await voiceDelivery(voice, { type: "get_financial_overview" } as never, { kind: "text", text: "facts", chart: card }, { userText: "how's my month looking?", profile: profile(), channel: "web" });
    expect(voice).not.toHaveBeenCalled();
    expect(delivery.text).toBe("facts");
  });
});
