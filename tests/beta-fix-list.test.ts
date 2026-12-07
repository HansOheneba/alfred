import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const pages = vi.hoisted(() => ({ props: [] as { label: string; onClose?: () => void; onEscape?: () => void }[] }));
vi.mock("@/app/components/form-kit", async (original) => ({
  ...await original<typeof import("@/app/components/form-kit")>(),
  Page: (props: { label: string; children: ReactNode; onClose?: () => void; onEscape?: () => void }) => { pages.props.push(props); return createElement("div", null, props.children); },
}));
vi.mock("@/app/components/category-catalog", () => ({ useCategoryLook: () => () => ({ tone: "other", icon: "tag" }), useCustomCategories: () => [], useRefreshCategories: () => () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }), usePathname: () => "/activity", useSearchParams: () => new URLSearchParams() }));

import { ActivityScreen, Detail, savedLine } from "@/app/activity/activity";
import { liveSearchApi } from "@/app/activity/search-api";
import { readSearchPayment } from "@/app/activity/search-log";
import { isSettledBy } from "@/app/chat/chat-panel";
import { ADD_FROM_ACTIVITY, AddPayment, TELL_ALFRED, backFrom, tellAlfred } from "@/app/components/add-payment";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import type { LedgerRow } from "@/lib/finance/analytics";
import { exampleHint } from "@/lib/finance/example-money";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { HomeScreen } from "@/app/dashboard/home";
import { setupDone, setupRows, setupSteps } from "@/lib/web/home-setup";
import { rememberSaved, takeSaved } from "@/lib/web/just-saved";
import { profile } from "./helpers";

afterEach(() => { pages.props.length = 0; });

const row: LedgerRow = { id: "00000000-0000-4000-8000-000000000001", date: "2026-12-01", type: "expense", minor: 4_500, amount: "45.00", currency: "GHS", category: "Food", description: "Lunch", paymentMethod: "Cash" };

describe("the payment detail sheet", () => {
  it("closes on Escape on a phone, where there is nothing beside it to click", () => {
    const onClose = vi.fn();
    renderToStaticMarkup(createElement(Detail, { row, today: "2026-12-01", web: false, onClose, onEdit: () => {}, onDeleted: () => {} }));
    const page = pages.props.at(-1)!;
    expect(page.onClose).toBeUndefined();
    expect(page.onEscape).toBe(onClose);
  });

  it("still closes on Escape or a click beside it on the web", () => {
    const onClose = vi.fn();
    renderToStaticMarkup(createElement(Detail, { row, today: "2026-12-01", web: true, onClose, onEdit: () => {}, onDeleted: () => {} }));
    expect(pages.props.at(-1)).toMatchObject({ onClose, onEscape: onClose });
  });
});

describe("the Tell Alfred button", () => {
  it("says where it goes: Tell Alfred with a chat icon, not a plus and Add transaction", () => {
    const markup = renderToStaticMarkup(createElement(AddPayment));
    expect(markup).toContain("Tell Alfred");
    expect(markup).not.toContain("Add transaction");
    expect(markup).toContain(`href="${TELL_ALFRED.replace("&", "&amp;")}"`);
  });

  it("opens chat ready to type from Home, Activity and Budgets, each with the way back", () => {
    expect(TELL_ALFRED).toBe("/chat?focus=1&from=home");
    expect(ADD_FROM_ACTIVITY).toBe("/chat?focus=1&from=activity");
    expect(tellAlfred("budgets")).toBe("/chat?focus=1&from=budgets");
    // Chat shows "Fill it in myself" and the way back whenever it was opened from one of them.
    expect(backFrom("home")).toEqual({ href: "/dashboard", label: "Back to Dashboard" });
    expect(backFrom("activity")).toEqual({ href: "/activity", label: "Back to Activity" });
    expect(backFrom("budgets")).toEqual({ href: "/budgets", label: "Back to Budgets" });
    expect(backFrom(undefined)).toBeNull();
    expect(backFrom("https://example.com")).toBeNull();
  });

  it("gives the empty message box an example to type, sized for their currency", () => {
    expect(exampleHint("GHS")).toBe("e.g. 50 on lunch");
    expect(exampleHint("PLN")).toBe("e.g. 40 on lunch");
    expect(exampleHint("NGN")).toBe("e.g. 3,000 on lunch");
  });
});

describe("a save made by hand", () => {
  const storage = () => {
    const kept = new Map<string, string>();
    return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  };
  const lunch = { item: "QA manual2", amount: "15.00", currency: "GHS", category: "Food" };

  it("is said once on the tab they go back to, and only while it's fresh", () => {
    const box = storage();
    rememberSaved(box, lunch, 1_000);
    expect(takeSaved(box, 30_000)).toMatchObject(lunch);
    // Read once: a reload doesn't say it again.
    expect(takeSaved(box, 31_000)).toBeNull();
    rememberSaved(box, lunch, 1_000);
    expect(takeSaved(box, 1_000 + 2 * 60_000 + 1)).toBeNull();
    expect(takeSaved(undefined)).toBeNull();
    expect(savedLine(lunch)).toBe("Saved · QA manual2 · GHS 15.00");
  });
});

describe("Activity with very large amounts", () => {
  it("shortens the month's In and Out instead of cutting them off", () => {
    const markup = renderToStaticMarkup(createElement(ActivityScreen, {
      currency: "GHS", today: "2026-12-01", month: { income: 200_000, spent: 500_000_025_500 },
      firstPage: { rows: [row], total: 1, nextCursor: null, version: "v", queryKey: "k", categories: ["Food"], methods: ["Cash"] },
    }));
    // The phone's two tiles are narrow: the big one is shortened, the ordinary one is written in full.
    expect(markup).toContain('<b class="out">−GHS 5B</b>');
    expect(markup).toContain('<b class="in">+GHS 2,000</b>');
    expect(markup).not.toContain('<b class="out">−GHS 5,000,000,255</b>');
  });
});

describe("Activity search", () => {
  it("reads the text as a payment in the browser: typing never calls the server", () => {
    expect(readSearchPayment("50 on bolt", "GHS")).toMatchObject({ type: "expense", item: "Bolt", amount: "50.00", category: "Transport" });
    expect(readSearchPayment("bolt", "GHS")).toBeNull();
    expect(readSearchPayment("", "GHS")).toBeNull();
    expect(readSearchPayment(`50 on ${"x".repeat(60)}`, "GHS")).toBeNull();
    // The only calls search can make are for matching payments, and saving or undoing one on a tap.
    expect(Object.keys(liveSearchApi).sort()).toEqual(["log", "page", "undo"]);
  });
});

describe("a card answered by typing", () => {
  it("is settled like one answered by its button, so it never reads Not saved after the save", async () => {
    const store = new MemoryFinanceStore();
    let id = 0, cards = 0;
    const yesterday: InterpretedAction = { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "90.00", currency: "GHS", category: "Food", description: "Lunch", date: "2026-11-30", payment_method: null, notes: null }] } as InterpretedAction;
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
      store, messages: new MemoryMessageLog(), now: () => new Date("2026-12-01T18:00:00.000Z"), interpret: vi.fn(async () => yesterday),
      createId: () => `7a1b2c3d-9191-4191-8191-${String(++id).padStart(12, "0")}`,
      createActionId: () => `typed-card-${++cards}`,
    };
    const asked = await handleProfileTurn(profile(42), { text: "lunch 90 yesterday", clientId: "6f0a3c2e-6161-4161-8161-000000000001" }, deps);
    expect(asked.actionId).toBeTruthy();
    const done = await handleProfileTurn(profile(42), { text: "yes", clientId: "6f0a3c2e-6161-4161-8161-000000000002" }, deps);
    expect(done.settledActionId).toBe(asked.actionId);
    expect((await store.listTransactions("42")).filter((item) => item.status === "active")).toHaveLength(1);
    expect(isSettledBy(asked.actionId, undefined, done.settledActionId)).toBe(true);
    expect(isSettledBy(asked.actionId, asked.actionId, undefined)).toBe(true);
    expect(isSettledBy("another-card", undefined, done.settledActionId)).toBe(false);
    expect(isSettledBy(null, undefined, undefined)).toBe(false);
  });
});

describe("Home, in the two states the report asked to check", () => {
  it("with only a budget: the checklist stays, with just that step ticked", () => {
    const steps = setupSteps({ rows: setupRows([], []), budgetCount: 1 });
    expect(steps.map((step) => [step.key, step.done])).toEqual([["earned", false], ["spent", false], ["budgeted", true]]);
    expect(setupDone(steps)).toBe(false);
    const markup = renderToStaticMarkup(createElement(HomeScreen, { name: "Kasia", currency: "PLN", today: "2026-12-02", monthly: [], monthCategories: {}, budgets: [], recent: [], hasPayments: false, steps }));
    expect(markup).toContain("1 of 3 done");
    expect(markup).toContain("Log your first spend");
  });

  it("with a huge amount: the month card shortens what went out and came in instead of cutting them off", () => {
    const steps = setupSteps({ rows: [{ type: "income" }, { type: "expense" }], budgetCount: 1 });
    expect(setupDone(steps)).toBe(true);
    const markup = renderToStaticMarkup(createElement(HomeScreen, {
      name: "Kasia", currency: "GHS", today: "2026-12-02", monthly: [{ month: "2026-12", income: 200_000, spent: 10_000_800_032_400 }],
      monthCategories: { "2026-12": [{ category: "Food", minor: 10_000_800_032_400 }] }, budgets: [], recent: [row], hasPayments: true, steps,
    }));
    expect(markup).toContain("<b>100B</b>");
    expect(markup).toContain("<small>GHS</small><b>2,000</b><em>.00</em>");
    expect(markup).not.toContain("100,008,000,324.00</span>");
  });
});

describe("Home's month card", () => {
  const card = (patch: Partial<Parameters<typeof HomeScreen>[0]> = {}) => renderToStaticMarkup(createElement(HomeScreen, {
    name: "Kasia", currency: "GHS", today: "2026-12-04", monthly: [{ month: "2026-12", income: 980_000, spent: 62_400 }],
    monthCategories: { "2026-12": [{ category: "Food", minor: 62_400 }] }, budgets: [], recent: [row], hasPayments: true, steps: [],
    dayTotals: [{ date: "2026-11-30", spent: 99_999, income: 0 }, { date: "2026-12-01", spent: 40_000, income: 0 }, { date: "2026-12-02", spent: 0, income: 80_000 }, { date: "2026-12-03", spent: 22_400, income: 0 }], ...patch,
  }));

  it("gives money in and money out the same size, side by side, and never says what's left", () => {
    const html = card();
    expect(html).toMatch(/Came in<\/span><span class="figure half"><small>GHS<\/small><b>9,800<\/b><em>.00<\/em>.*Went out<\/span><span class="figure half"><small>GHS<\/small><b>624<\/b><em>.00<\/em>/);
    expect(html).not.toMatch(/Left this month|of income| a day/);
  });

  it("steps big amounts down so they fit their half, dropping pennies from a million", () => {
    const html = card({ monthly: [{ month: "2026-12", income: 25_000_000, spent: 1_248_091_550 }] });
    expect(html).toContain('<span class="figure half small"><small>GHS</small><b>250,000</b><em>.00</em></span>');
    expect(html).toContain('<span class="figure half small"><small>GHS</small><b>12,480,916</b></span>');
    expect(card({ monthly: [{ month: "2026-12", income: 0, spent: 12_345_678_900 }] })).toContain('<span class="figure half smaller"><small>GHS</small><b>123,456,789</b></span>');
  });

  it("draws money in above the line and money out below it, each to its own scale, a bar for every day, the rest still to come flat", () => {
    const html = card();
    const up = html.match(/<div class="up">(.*?)<\/div>/)?.[1] ?? "";
    const down = html.match(/<div class="down">(.*?)<\/div>/)?.[1] ?? "";
    for (const row of [up, down]) {
      expect(row.match(/<i/g)).toHaveLength(31);
      expect(row.match(/class="future"/g)).toHaveLength(27);
    }
    expect(up).toContain('<i style="height:2px"></i><i style="height:26px"></i><i style="height:2px"></i><i class="today" style="height:2px"></i>');
    expect(down).toContain('<i style="height:26px"></i><i style="height:2px"></i><i style="height:15px"></i><i class="today" style="height:2px"></i>');
    expect(html).toContain("<span>1 Dec</span><span>31 Dec</span>");
  });
});

describe("the Budgets page", () => {
  it("has no floating Tell Alfred, because Set a budget with Alfred is already there", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("app/budgets/budgets.tsx", "utf8");
    expect(source).not.toContain("AddPayment");
    expect(source).toContain("Set a budget with Alfred");
  });
});
