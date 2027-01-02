import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ owner: vi.fn(), overview: vi.fn(), milestones: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/web/api", () => ({ requireOwner: mocks.owner }));
vi.mock("@/lib/web/overview", () => ({ loadOverview: mocks.overview }));
vi.mock("@/lib/milestones/home", () => ({ loadMilestonesHome: mocks.milestones }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

import { GET } from "@/app/api/overview/route";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { appOverview } from "@/lib/web/app-overview";
import type { OverviewTransactionPage } from "@/lib/web/overview-transactions";

const OWNER = "fictional-app-owner";
const budget = { budgetId: "b1", period: "2026-12", category: "Food", amount: "500.00", currency: "GHS", spentMinor: 62_000, budgetMinor: 50_000, remainingMinor: 0 };
const firstPage: OverviewTransactionPage = {
  rows: [{ id: "t1", date: "2026-12-09", type: "expense", minor: 4_500, amount: "45.00", currency: "GHS", category: "Food", description: "Lunch", paymentMethod: "MoMo" }],
  total: 1, nextCursor: null, version: "a".repeat(64), queryKey: "fictional-query", categories: ["Food"], methods: ["MoMo"],
};
const monthly = [{ month: "2026-12", label: "Dec", spent: 4_500, income: 0, aside: 0 }];
const monthCategories = { "2026-12": [{ category: "Food", minor: 4_500 }] };
const dayTotals = [{ date: "2026-12-09", spent: 4_500, income: 0, aside: 0 }];
const loaded = {
  ledger: {
    today: "2026-12-10", currency: "GHS", rows: [], budgets: [budget], goals: [], insights: ["fictional insight"],
    bank: { connected: true, lastUsedAt: null, lastEmptyAt: null, accountNames: ["Fictional MoMo"], needsLabel: [], balances: [] },
    owed: [], owe: [], bills: [], pinned: [], accounting: { availability: "ready", revision: 3, balances: [], loans: [], issues: [] },
  },
  summary: { monthly, monthCategories, monthAside: {}, dayTotals, totalRowCount: 1, reports: { all: {} }, categoryTrends: { Food: [] }, pace: {}, setup: {} },
  firstPage,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.owner.mockResolvedValue({ profile: { profileId: OWNER, currency: "GHS" }, settings: { supabase: {} } });
  mocks.overview.mockResolvedValue(loaded);
  mocks.milestones.mockResolvedValue(null);
});

describe("the app's overview", () => {
  it("keeps what the Dashboard, Activity and Budgets show and nothing else", () => {
    const overview = appOverview(loaded as unknown as Parameters<typeof appOverview>[0]);
    expect(overview).toEqual({ today: "2026-12-10", currency: "GHS", budgets: [budget], tracked: [], monthly: [{ month: "2026-12", label: "Dec", spent: 4_500, income: 0 }], monthCategories, dayTotals: [{ date: "2026-12-09", spent: 4_500, income: 0 }], hasPayments: true, firstPage });
    const sent = JSON.stringify(overview);
    for (const secret of ["Fictional MoMo", "fictional insight", "accounting", "reports", "categoryTrends"]) expect(sent).not.toContain(secret);
  });

  it("counts savings and investments as money that went out, and lists them in where it went", () => {
    const summary = {
      ...loaded.summary,
      monthly: [{ month: "2026-12", label: "Dec", spent: 4_500, income: 0, aside: 70_000 }, { month: "2027-01", label: "Jan", spent: 0, income: 0, aside: 2_000 }],
      monthAside: { "2026-12": [{ category: "Savings", minor: 69_000 }, { category: "Investment", minor: 1_000 }], "2027-01": [{ category: "Savings", minor: 2_000 }] },
      dayTotals: [{ date: "2026-12-09", spent: 4_500, income: 0, aside: 70_000 }, { date: "2027-01-01", spent: 0, income: 0, aside: 2_000 }],
    };
    const sent = appOverview({ ...loaded, summary } as unknown as Parameters<typeof appOverview>[0]);
    expect(sent.monthly.map((month) => month.spent)).toEqual([74_500, 2_000]);
    expect(sent.dayTotals.map((day) => day.spent)).toEqual([74_500, 2_000]);
    expect(sent.monthCategories).toEqual({
      "2026-12": [{ category: "Savings", minor: 69_000 }, { category: "Food", minor: 4_500 }, { category: "Investment", minor: 1_000 }],
      "2027-01": [{ category: "Savings", minor: 2_000 }],
    });
    for (const month of sent.monthly) expect(sent.monthCategories[month.month].reduce((sum, item) => sum + item.minor, 0)).toBe(month.spent);
  });

  it("says there are no payments yet when the ledger is empty", () => {
    const empty = { ...loaded, summary: { ...loaded.summary, totalRowCount: 0 } };
    expect(appOverview(empty as unknown as Parameters<typeof appOverview>[0]).hasPayments).toBe(false);
  });
});

describe("GET /api/overview", () => {
  it("answers the signed-in owner's overview, every month and kind of payment, never cached", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, ownerId: OWNER, overview: { today: "2026-12-10", hasPayments: true, firstPage } });
    expect(body.overview.bank).toBeUndefined();
    expect(mocks.overview).toHaveBeenCalledWith({ profileId: OWNER, currency: "GHS" }, { supabase: {} }, expect.objectContaining({ preset: "all", category: null }));
  });

  it("carries milestones for Home, and still answers when they can't be read", async () => {
    const milestones = { progress: { daysThisWeek: 2 }, loggedForYou: [] };
    mocks.milestones.mockResolvedValue(milestones);
    expect((await (await GET()).json()).overview.milestones).toEqual(milestones);
    mocks.milestones.mockRejectedValue(new Error("fictional database detail"));
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).overview.milestones).toBeNull();
  });

  it("asks someone signed out to sign in, before reading anything", async () => {
    mocks.owner.mockResolvedValue(Response.json({ ok: false, text: "Sign in first." }, { status: 401 }));
    const response = await GET();
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.overview).not.toHaveBeenCalled();
  });

  it("says the view is updating while the durable display rebuilds", async () => {
    mocks.overview.mockRejectedValue(new DurableDisplayUpdating());
    const response = await GET();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: false, updating: true, text: "Alfred is updating your financial view. Please try again shortly." });
  });

  it("hides storage details when the read fails", async () => {
    mocks.overview.mockRejectedValue(new Error("fictional database detail"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("fictional database detail");
  });
});
