import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/components/category-catalog", () => ({ useCategoryLook: () => () => ({ tone: "other", icon: "tag" }) }));

import { BudgetOfferCard } from "@/app/chat/chat-panel";
import { dismissOffer, setOfferedBudget, TrackedCard } from "@/app/components/tracked-card";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { budgetOffer, chosenTracked, cleanAmount, offerText, suggestionText, trackedCards, type OfferRow, type TrackedCategory } from "@/lib/finance/budget-offer";
import { canOfferAgain, MemoryTrackedStore } from "@/lib/finance/tracked-store";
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
  it("waits for about a week of logging when a category has only a few spends", () => {
    const recent = [pay("2026-11-26"), spend("2026-11-27", 80), spend("2026-11-29", 90), spend("2026-11-30", 67)];
    expect(offer(recent)).toBeNull();
    // Seven days exactly is enough for three spends.
    expect(offer([pay("2026-11-24"), ...recent.slice(1)])).not.toBeNull();
  });

  it("doesn't wait once a category has enough entries of its own", () => {
    // Day one, five lunches: PLN 200 so far, worked out over a week rather than one day.
    const firstDay = [spend(TODAY, 40), spend(TODAY, 40), spend(TODAY, 40), spend(TODAY, 40), spend(TODAY, 40)];
    expect(offer(firstDay.slice(0, 4))).toBeNull();
    expect(offer(firstDay)).toBe(cleanAmount((20_000 / 7) * 30));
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
    expect(cards).toEqual([{ category: "Food", spentMinor: 1_200, offerMinor: 25_000, offerShown: false, weekMinor: 7_900 }]);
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

describe("the budget suggestion in chat", () => {
  const profile = { profileId: "owner-1", timezone: "UTC", currency: "PLN" } as UserProfile;
  const NOW = new Date("2026-12-01T09:00:00Z");
  /** Someone who picked nothing in onboarding: nothing tracked, a month of real Food spending. */
  const setup = (rows: OfferRow[] = month, candidates = ["Food"]) => {
    const tracked = new MemoryTrackedStore();
    const log = new MemoryMessageLog();
    const cards = async (today: string) => trackedCards({ tracked: await tracked.list("owner-1"), rows, limited: new Set(), currency: "PLN", today });
    return { tracked, log, deps: { tracked, log, cards, candidates: async () => candidates } };
  };

  it("is written in their own currency, from what they really spent", () => {
    expect(suggestionText("Food", 350_000, "GHS", 85_000)).toBe("You've spent GH₵850 on food this week. Want a monthly food budget of GH₵3,500?");
    expect(suggestionText("Food", 24_000, "PLN", 6_700)).toBe("You've spent 67 zł on food this week. Want a monthly food budget of 240 zł?");
    expect(suggestionText("Transport", 9_000, "USD")).toBe("Want a monthly transport budget of $90?");
  });

  it("is posted once for a category with real spending that nobody picked, with the amount to set", async () => {
    const { log, tracked, deps } = setup();
    expect(await postBudgetOffers(profile, deps, NOW)).toBe(1);
    expect(await postBudgetOffers(profile, deps, new Date("2026-12-01T10:00:00Z"))).toBe(0);
    const messages = await log.listRecent("owner-1", 10);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ role: "assistant", intent: "budget_offer", body: "You've spent 67 zł on food this week. Want a monthly food budget of 240 zł?", budgetOffer: { category: "Food", minor: 24_000, currency: "PLN" } });
    // Alfred watches it for the offer, but it isn't a category they chose: no card on Budgets or Home.
    expect(await tracked.list("owner-1")).toMatchObject([{ category: "Food", suggested: true }]);
    expect(chosenTracked(await tracked.list("owner-1"))).toEqual([]);
  });

  it("makes one suggestion at a time, biggest first, and never one for money that isn't a budget's", async () => {
    const rows = [...month, spend("2026-11-06", 30, "Transport"), spend("2026-11-16", 30, "Transport"), spend("2026-11-26", 30, "Transport"), spend("2026-11-07", 500, "Investment"), spend("2026-11-17", 500, "Investment"), spend("2026-11-27", 500, "Investment")];
    const { log, deps } = setup(rows, ["Investment", "Food", "Transport"]);
    expect(await postBudgetOffers(profile, deps, NOW)).toBe(1);
    expect((await log.listRecent("owner-1", 10)).map((message) => message.budgetOffer?.category)).toEqual(["Food"]);
  });

  it("isn't posted before there's enough spending", async () => {
    const { log, deps } = setup(month.slice(0, 3));
    expect(await postBudgetOffers(profile, deps, NOW)).toBe(0);
    expect(await log.listRecent("owner-1", 10)).toEqual([]);
  });

  it("isn't repeated soon after not now, and comes back after 30 days", async () => {
    const { log, tracked, deps } = setup();
    expect(await postBudgetOffers(profile, deps, NOW)).toBe(1);
    await tracked.dismiss("owner-1", "Food", new Date("2026-12-01T09:05:00Z"));
    const later = (date: string) => ({ ...deps, cards: async (today: string) => trackedCards({ tracked: await tracked.list("owner-1"), rows: [...month, spend(date, 80), spend(date, 80), spend(date, 80)], limited: new Set<string>(), currency: "PLN", today }) });
    expect(await postBudgetOffers(profile, later("2026-12-10"), new Date("2026-12-10T09:00:00Z"))).toBe(0);
    expect(await postBudgetOffers(profile, later("2026-12-30"), new Date("2026-12-30T09:00:00Z"))).toBe(0);
    expect(await postBudgetOffers(profile, later("2026-12-31"), new Date("2026-12-31T09:05:00Z"))).toBe(1);
    expect(await log.listRecent("owner-1", 10)).toHaveLength(2);
  });

  it("an offer they haven't answered is never repeated", () => {
    const shown = { offerShownAt: "2026-12-01T09:00:00.000Z", offerDismissedAt: null };
    expect(canOfferAgain(shown, new Date("2027-06-01T09:00:00Z"))).toBe(false);
    expect(canOfferAgain({ offerShownAt: null, offerDismissedAt: null }, NOW)).toBe(true);
  });

  it("shows Set it and Not now", () => {
    const html = renderToStaticMarkup(createElement(BudgetOfferCard, { text: "Want a monthly food budget of 240 zł?", offer: { category: "Food", minor: 24_000, currency: "PLN", open: true } }));
    expect(html).toContain(">Set it<");
    expect(html).toContain(">Not now<");
    expect(html).not.toContain(">Change<");
  });
});
