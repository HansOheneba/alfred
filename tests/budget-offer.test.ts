import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/components/category-catalog", () => ({ useCategoryLook: () => () => ({ tone: "other", icon: "tag" }) }));

import { dismissOffer, setOfferedBudget, TrackedCard } from "@/app/components/tracked-card";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { budgetOffer, cleanAmount, offerText, trackedCards, type OfferRow, type TrackedCategory } from "@/lib/finance/budget-offer";
import { MemoryTrackedStore } from "@/lib/finance/tracked-store";
import { postBudgetOffers } from "@/lib/web/chat-budget-offers";
import type { UserProfile } from "@/lib/config";

const TODAY = "2026-12-01";
const food: TrackedCategory = { category: "Food", offerShownAt: null, offerDismissedAt: null };
const spend = (date: string, units: number, category = "Food"): OfferRow => ({ date, type: "expense", category, minor: units * 100, currency: "PLN" });
const pay = (date: string): OfferRow => ({ date, type: "income", category: "Salary", minor: 400_000, currency: "PLN" });
/** 30 days of data, three Food spends adding up to PLN 237. */
const month = [pay("2026-11-01"), spend("2026-11-05", 80), spend("2026-11-15", 90), spend("2026-11-28", 67)];
const offer = (rows: OfferRow[], tracked = food, hasLimit = false) => budgetOffer({ tracked, rows, currency: "PLN", today: TODAY, hasLimit });

afterEach(() => vi.unstubAllGlobals());

describe("the limit offer", () => {
  it("waits for 14 days of data", () => {
    const recent = [pay("2026-11-20"), spend("2026-11-21", 80), spend("2026-11-25", 90), spend("2026-11-30", 67)];
    expect(offer(recent)).toBeNull();
    // 14 days exactly is enough.
    expect(offer([pay("2026-11-17"), ...recent.slice(1)])).not.toBeNull();
  });

  it("waits for 3 spends in the category", () => {
    expect(offer(month.slice(0, 3))).toBeNull();
    expect(offer([...month.slice(0, 3), spend("2026-11-28", 67, "Transport")])).toBeNull();
  });

  it("offers the real projected monthly spend, rounded clean", () => {
    // PLN 237 over 30 days is PLN 237 a month, offered as PLN 240.
    expect(offer(month)).toBe(24_000);
    expect(offerText("Food", 24_000, "PLN")).toBe("You spend about PLN 240 a month on Food. Make that your budget?");
    // PLN 237 over 60 days projects to about PLN 118.50 a month: PLN 120.
    expect(offer([pay("2026-10-02"), ...month.slice(1)])).toBe(12_000);
  });

  it("looks at the last 90 days at most", () => {
    const old = [pay("2026-01-01"), spend("2026-02-01", 5000), spend("2026-02-02", 5000), ...month.slice(1)];
    // The February spends are outside the window: PLN 237 over 90 days is PLN 79 a month.
    expect(offer(old)).toBe(7_900);
  });

  it("isn't offered once there's a limit this month", () => {
    expect(offer(month, food, true)).toBeNull();
  });

  it("stays away for 30 days after not now", () => {
    expect(offer(month, { ...food, offerDismissedAt: "2026-11-05T10:00:00.000Z" })).toBeNull();
    expect(offer(month, { ...food, offerDismissedAt: "2026-11-02T10:00:00.000Z" })).toBeNull();
    expect(offer(month, { ...food, offerDismissedAt: "2026-11-01T10:00:00.000Z" })).toBe(24_000);
  });

  it("rounds to two significant figures", () => {
    expect([4_500, 23_700, 148_300, 1_234_567, 700].map(cleanAmount)).toEqual([4_500, 24_000, 150_000, 1_200_000, 700]);
  });
});

describe("tracked cards", () => {
  it("show this month's spending, and leave out categories with a limit", () => {
    const cards = trackedCards({ tracked: [food, { ...food, category: "Transport" }], rows: [...month, spend("2026-12-01", 12)], limited: new Set(["Transport"]), currency: "PLN", today: TODAY });
    // December's PLN 12 counts too: PLN 249 over 30 days, offered as PLN 250.
    expect(cards).toEqual([{ category: "Food", spentMinor: 1_200, offerMinor: 25_000, offerShown: false }]);
  });

  it("render spending only: no bar, no share, no left, no label", () => {
    const html = renderToStaticMarkup(createElement(TrackedCard, { item: { category: "Food", spentMinor: 24_000, offerMinor: null, offerShown: false }, currency: "PLN", month: "2026-12", onChange: () => undefined, onSaved: () => undefined }));
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    expect(text).toContain("Food");
    expect(text).toMatch(/240(\.00)? spent this month/);
    expect(text).not.toMatch(/left|%|[Ss]uggest|Set it|Change/);
    expect(html).not.toMatch(/<progress|role="progressbar"|meter/);
  });

  it("carry the offer line with Set it and Change when there's one", () => {
    const html = renderToStaticMarkup(createElement(TrackedCard, { item: { category: "Food", spentMinor: 24_000, offerMinor: 24_000, offerShown: true }, currency: "PLN", month: "2026-12", onChange: () => undefined, onSaved: () => undefined }));
    expect(html).toContain("You spend about PLN 240 a month on Food. Make that your budget?");
    expect(html).toContain(">Set it<");
    expect(html).toContain(">Change<");
  });
});

describe("Set it and not now", () => {
  it("Set it creates exactly the offered budget", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await setOfferedBudget("Food", 24_000, "2026-12")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/budgets");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ category: "Food", amount: "240.00", period: "2026-12" });
  });

  it("not now asks for the 30-day rest", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await dismissOffer("Food")).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual(["/api/budgets/tracked", "PATCH", { category: "Food" }]);
  });

  it("a dismissed offer stays hidden on the card for 30 days, then comes back", () => {
    const store = new MemoryTrackedStore();
    store.items.push({ ownerId: "o", ...food });
    return store.dismiss("o", "Food", new Date("2026-11-20T09:00:00Z")).then(async () => {
      const [tracked] = await store.list("o");
      const card = (today: string) => trackedCards({ tracked: [tracked], rows: month, limited: new Set(), currency: "PLN", today })[0].offerMinor;
      expect(card("2026-12-01")).toBeNull();
      expect(card("2026-12-19")).toBeNull();
      expect(card("2026-12-20")).not.toBeNull();
    });
  });
});

describe("the chat offer", () => {
  const profile = { profileId: "owner-1", timezone: "UTC", currency: "PLN" } as UserProfile;
  const setup = () => {
    const tracked = new MemoryTrackedStore();
    tracked.items.push({ ownerId: "owner-1", ...food });
    const log = new MemoryMessageLog();
    const cards = async (today: string) => trackedCards({ tracked: await tracked.list("owner-1"), rows: month, limited: new Set(), currency: "PLN", today });
    return { tracked, log, deps: { tracked, log, cards, candidates: async () => ["Food"] } };
  };

  it("is posted once, with the real amount and its buttons", async () => {
    const { log, deps } = setup();
    expect(await postBudgetOffers(profile, deps, new Date("2026-12-01T09:00:00Z"))).toBe(1);
    expect(await postBudgetOffers(profile, deps, new Date("2026-12-01T10:00:00Z"))).toBe(0);
    const messages = await log.listRecent("owner-1", 10);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ role: "assistant", body: "You spend about PLN 240 a month on Food. Make that your budget?", budgetOffer: { category: "Food", minor: 24_000, currency: "PLN" } });
  });

  it("isn't posted before the thresholds", async () => {
    const { log, deps } = setup();
    const early = { ...deps, cards: async () => trackedCards({ tracked: [food], rows: month.slice(0, 3), limited: new Set(), currency: "PLN", today: TODAY }) };
    expect(await postBudgetOffers(profile, early, new Date("2026-12-01T09:00:00Z"))).toBe(0);
    expect(await log.listRecent("owner-1", 10)).toEqual([]);
  });
});
