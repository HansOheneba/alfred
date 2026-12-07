import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/components/category-catalog", () => ({ useCategoryLook: () => () => ({ tone: "other", icon: "tag" }), useCustomCategories: () => [], useRefreshCategories: () => () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }), usePathname: () => "/budgets", useSearchParams: () => new URLSearchParams() }));

import { ActivityScreen } from "@/app/activity/activity";
import { BudgetsScreen } from "@/app/budgets/budgets";
import { CategoriesPage } from "@/app/settings/settings-screen";
import { categoryPhrase } from "@/lib/finance/categories";
import { addCategoryFor, mergeTargets } from "@/lib/finance/category-remove";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { simpleLog } from "@/lib/finance/simple-log";
import { normalizeDrafts } from "@/lib/finance/transactions";
import type { CategoryRecord } from "@/lib/finance/types";
import type { LedgerBudget } from "@/lib/web/ledger";
import { profile } from "./helpers";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const fitness: CategoryRecord = { categoryId: "cat-fit", userId: "42", name: "Fitness", type: "expense", createdAt: NOW.toISOString(), rowNumber: 1 };
const count = (text: string, part: string) => text.split(part).length - 1;

function budget(category: string, budgetMinor: number, spentMinor: number): LedgerBudget {
  return { budgetId: `b-${category}`, period: "2026-12", category, currency: "GHS", amount: (budgetMinor / 100).toFixed(2), budgetMinor, spentMinor, remainingMinor: budgetMinor - spentMinor } as LedgerBudget;
}

describe("Budgets", () => {
  it("shortens a large total in the hero the way the cards do", () => {
    const markup = renderToStaticMarkup(createElement(BudgetsScreen, {
      currency: "GHS", today: "2026-12-03", used: [],
      budgets: [budget("Food", 60_000_000_000, 5_500), budget("Transport", 50_000_000_000, 0)],
    }));
    expect(markup).not.toContain("1,099,999,945.00");
    expect(markup).toContain("<small>GHS</small><b>1.1B</b>");
    expect(markup).toContain("of GHS 1.1B");
    expect(markup).toContain("GHS 600M");
  });

  it("offers Set a budget with Alfred once, floating, with Set it manually on the list heading", () => {
    const some = renderToStaticMarkup(createElement(BudgetsScreen, { currency: "GHS", today: "2026-12-03", used: [], budgets: [budget("Food", 50_000, 0)] }));
    // One button: the header pill on web, floating above the tab bar on phones. The list heading makes one by hand.
    expect(count(some, "Set a budget with Alfred")).toBe(1);
    expect(some).toMatch(/<h2 id="budgets-list">Your budgets<\/h2><button type="button">Set it manually<svg/);
    expect(count(some, "Set it manually")).toBe(1);
    expect(some).not.toContain("add-card");
    const none = renderToStaticMarkup(createElement(BudgetsScreen, { currency: "GHS", today: "2026-12-03", used: [], budgets: [] }));
    // With no budgets the empty state's button is the only one, on both layouts.
    expect(count(none, "Set a budget with Alfred")).toBe(1);
    expect(none).not.toContain("new-budget");
  });
});

describe("Activity with no payments", () => {
  it("shows one Tell Alfred button", () => {
    const markup = renderToStaticMarkup(createElement(ActivityScreen, {
      currency: "GHS", today: "2026-12-03", month: { income: 0, spent: 0 },
      firstPage: { rows: [], total: 0, nextCursor: null, version: "v", queryKey: "k", categories: [], methods: [] },
    }));
    expect(count(markup, ">Tell Alfred<")).toBe(1);
  });
});

describe("Settings › Categories", () => {
  it("says how to add one when there are none, and has an Add button", () => {
    const markup = renderToStaticMarkup(createElement(CategoriesPage, { onBack: () => {} }));
    expect(markup).toContain("No categories of your own yet. Add one below, or ask Alfred in chat.");
    expect(markup).toContain("Add a category");
  });

  it("adds a category, returns one they already have, and refuses a built-in name", async () => {
    const store = new MemoryFinanceStore();
    let n = 0;
    const id = () => `cat-${++n}`;
    const added = await addCategoryFor(store, { profileId: "42" }, { name: "  Fitness ", type: "expense" }, NOW, id);
    expect(added).toMatchObject({ ok: true, category: { name: "Fitness", type: "expense" } });
    const again = await addCategoryFor(store, { profileId: "42" }, { name: "fitness", type: "expense" }, NOW, id);
    expect(again.ok && again.category.categoryId).toBe(added.ok && added.category.categoryId);
    expect((await store.listCategories!("42")).map((item) => item.name)).toEqual(["Fitness"]);
    expect(await addCategoryFor(store, { profileId: "42" }, { name: "Food", type: "expense" }, NOW, id)).toMatchObject({ ok: false, status: 400 });
  });

  it("never offers Savings or Investment as where a spending category's payments move", () => {
    const targets = mergeTargets(fitness, [fitness]);
    expect(targets[0]).toBe("Misc");
    expect(targets).not.toContain("Savings");
    expect(targets).not.toContain("Investment");
    expect(targets).toContain("Food");
  });
});

describe("a message that names its category", () => {
  it("saves the name without the category phrase", () => {
    expect(simpleLog("spent 20 on gym in Fitness", "GHS", [fitness])).toMatchObject({ item: "Gym", category: "Fitness" });
    expect(simpleLog("50 for groceries under Food", "GHS")).toMatchObject({ item: "Groceries", category: "Food" });
    expect(categoryPhrase("taxi in transport category", "expense")).toEqual({ item: "taxi", category: "Transport" });
  });

  it("keeps words after “in” that aren't a category", () => {
    expect(simpleLog("spent 15 on lunch in town", "GHS")).toMatchObject({ item: "Lunch in town" });
    expect(categoryPhrase("dinner in Osu", "expense")).toBeNull();
  });

  it("does the same for a payment Alfred read", () => {
    const read = normalizeDrafts([{ transaction_type: "expense", amount: "30.00", currency: "GHS", category: "Fitness", description: "gym in Fitness", date: null, payment_method: null, notes: null }], profile(42), "2026-12-03", [fitness]);
    expect(read.ok && read.drafts[0]).toMatchObject({ category: "Fitness", description: "Gym" });
    // A phrase naming another category than the one saved stays as written.
    const other = normalizeDrafts([{ transaction_type: "expense", amount: "30.00", currency: "GHS", category: "Food", description: "snacks in Fitness", date: null, payment_method: null, notes: null }], profile(42), "2026-12-03", [fitness]);
    expect(other.ok && other.drafts[0].description).toBe("snacks in Fitness");
  });
});
