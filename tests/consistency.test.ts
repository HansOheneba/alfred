import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { budgetCategory } from "@/lib/finance/budget-save";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/finance/categories";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { decidePending } from "@/lib/finance/pending";
import { REMOVE_NOTE } from "@/lib/finance/remove-copy";
import type { FinanceAction } from "@/lib/finance/schemas";
import { profile } from "./helpers";

vi.mock("@/app/components/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => createElement("main", null, children) }));

const { PaymentForm, paymentWays } = await import("@/app/components/add-payment");
const { RemoveChoice } = await import("@/app/activity/activity");
const { money } = await import("@/app/components/money-format");
const { PasswordRules } = await import("@/app/settings/settings-screen");
const NotFound = (await import("@/app/not-found")).default;

const form = (editing?: Parameters<typeof PaymentForm>[0]["editing"]) => renderToStaticMarkup(createElement(PaymentForm, {
  currency: "PLN", today: "2026-12-01", used: [], methods: ["Revolut"], onClose: () => {}, onSaved: () => {}, editing,
}));
const options = (markup: string) => [...markup.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((match) => match[1]);
/** The words on each button in the category picker, icons left out. */
const chips = (markup: string) => [...(markup.match(/<div class="pick">(.*?)<\/div>/)?.[1] ?? "").matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((match) => match[1].replace(/<[^>]+>/g, ""));
const labels = (markup: string) => [...markup.matchAll(/<(?:span|legend)>([^<]+)<\/(?:span|legend)>/g)].map((match) => match[1]);

describe("one payment form for adding and editing", () => {
  const edit = form({ transactionId: "t1", type: "expense", amount: "12.50", description: "Bolt", category: EXPENSE_CATEGORIES[0], date: "2026-11-30", paid: "MoMo" });
  const add = form();

  it("shows the same fields, labels and order", () => {
    expect(labels(edit)).toEqual(labels(add));
    expect(labels(add)).toEqual(expect.arrayContaining(["What was it?", "Category", "When", "Paid with"]));
  });

  it("offers the same category chips, with More and New, and the same Paid with choices", () => {
    expect(chips(edit)).toEqual(chips(add));
    expect(chips(add).slice(-2)).toEqual(["More", "New"]);
    expect(options(edit)).toEqual(options(add));
    expect(options(add)).toEqual(paymentWays(["Revolut"]));
  });

  it("keeps an unusual way of paying when editing, at the end", () => {
    expect(paymentWays(["Revolut"], "Manual / cash")).toEqual([...paymentWays(["Revolut"]), "Manual / cash"]);
  });
});

describe("money in the profile currency", () => {
  it.each([["GHS"], ["PLN"], ["USD"]])("%s", (currency) => {
    expect(money(148000, currency)).toBe(`${currency} 1,480.00`);
    expect(money(-500, currency)).toBe(`−${currency} 5.00`);
    expect(form().replace(/PLN/g, currency)).toContain(`<span>${currency}</span>`);
  });
});

describe("budgets are for spending", () => {
  it("refuses every income category and takes every spending one", () => {
    // "Other" names both kinds, so it is left to spending.
    for (const name of INCOME_CATEGORIES.filter((item) => item !== "Other")) expect(budgetCategory(name, []).ok, name).toBe(false);
    // Saving and investing are money out that isn't spending, so they're the built-ins that take no budget.
    for (const name of EXPENSE_CATEGORIES) expect(budgetCategory(name, []).ok, name).toBe(name !== "Investment" && name !== "Savings");
  });
});

describe("removing a payment", () => {
  it("says the same thing in chat and in Activity", async () => {
    const store = new MemoryFinanceStore();
    const owner = profile(42, { currency: "PLN" });
    let sequence = 0;
    const ctx = (): ActionContext => ({
      profile: owner, store, now: new Date("2026-12-01T10:00:00.000Z"), updateId: ++sequence, chatId: 0,
      confirmTransactions: "auto", pendingTtlMs: 900_000,
      createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
      createActionId: () => `action${++sequence}`,
      rates: async () => ({ PLN: 1 }),
    });
    const remove = vi.fn(async (): Promise<FinanceAction> => ({ type: "delete_transaction", transaction_id: null, description_query: "uber", undo_last: false }));
    const deps = { store, messages: new MemoryMessageLog(), createId: () => `id-${++sequence}` };
    const logged = await converse("uber 12", ctx(), { ...deps, interpret: vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Sure.", topic: "money" })) }, { channel: "web" });
    if (logged.kind === "confirm") await decidePending({ decision: "confirm", actionId: logged.actionId, chatId: null }, ctx());
    const asked = await converse("delete the uber one", ctx(), { ...deps, interpret: remove }, { channel: "web" });
    expect(asked.kind).toBe("confirm");
    expect(asked.text).toMatch(/^Remove Uber \(/);
    expect(asked.text).toContain(REMOVE_NOTE);

    const activity = renderToStaticMarkup(createElement(RemoveChoice, { name: "Bolt", busy: false, onRemove: () => {}, onKeep: () => {} }));
    expect(activity).toContain(REMOVE_NOTE);
    expect(activity).toContain('aria-label="Remove Bolt?"');
    expect(activity).toMatch(/<button[^>]*class="btn danger"[^>]*>(?:<span[^>]*>)+Remove<\/span>/);
  });
});

describe("adding a password", () => {
  it("shows what it needs from the start, and ticks it off", () => {
    expect(renderToStaticMarkup(createElement(PasswordRules, { password: "" }))).toMatch(/<li>.*At least 8 characters<\/li>/);
    expect(renderToStaticMarkup(createElement(PasswordRules, { password: "long enough" }))).toMatch(/<li class="met">.*At least 8 characters<\/li>/);
  });
});

describe("a page that doesn't exist", () => {
  it("says so and links home", () => {
    const markup = renderToStaticMarkup(createElement(NotFound));
    expect(markup).toContain("This page doesn’t exist");
    expect(markup).toMatch(/<a[^>]*href="\/dashboard"[^>]*>Go home<\/a>/);
  });
});

describe("an amount too big to save", () => {
  it("names the limit in forms, and keeps the plain hint for anything unreadable", async () => {
    const { amountProblem } = await import("@/lib/finance/money");
    expect(amountProblem("10000000000000")).toBe("That's more than Alfred can save: the most is 999,999,999,999.99.");
    expect(amountProblem("1,000,000,000,000.50")).toContain("999,999,999,999.99");
    expect(amountProblem("abc")).toBe("Enter a positive amount with up to two decimals.");
    expect(amountProblem("12.345")).toBe("Enter a positive amount with up to two decimals.");
  });
});
