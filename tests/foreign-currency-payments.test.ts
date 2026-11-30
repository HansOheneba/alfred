import { beforeEach, describe, expect, it, vi } from "vitest";

import { inOwnCurrency } from "@/lib/finance/transactions";
import type { TransactionDraft } from "@/lib/finance/types";

const mocks = vi.hoisted(() => ({ query: vi.fn(), convert: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/money/convert", () => ({ convertSavedMoney: mocks.convert }));

import { saveAccountSettings } from "@/lib/accounts/settings-store";

const draft = (amount: string, currency: string, notes = ""): TransactionDraft => ({
  transactionType: "expense", amount, currency, category: "Subscriptions", description: "Netflix", date: "2026-11-30", paymentMethod: "", notes,
});

describe("payments in another currency", () => {
  it("are kept in the person's own currency at today's rate, with what was paid in the note", async () => {
    const rates = vi.fn(async () => ({ USD: 11.8178 }));
    const [netflix, lunch] = (await inOwnCurrency([draft("20.00", "USD", "monthly"), draft("30.00", "GHS")], "GHS", rates))!;
    expect(rates).toHaveBeenCalledExactlyOnceWith("GHS", ["USD"]);
    expect(netflix).toMatchObject({ amount: "236.36", currency: "GHS", notes: "monthly · Paid USD 20.00" });
    expect(lunch).toMatchObject({ amount: "30.00", currency: "GHS", notes: "" });
  });

  it("need no rate when everything is already in their currency", async () => {
    const rates = vi.fn();
    const drafts = [draft("30.00", "GHS")];
    expect(await inOwnCurrency(drafts, "GHS", rates)).toBe(drafts);
    expect(rates).not.toHaveBeenCalled();
  });

  it("aren't saved when today's rate can't be read", async () => {
    expect(await inOwnCurrency([draft("20.00", "USD")], "GHS", async () => null)).toBeNull();
  });
});

describe("saving Settings", () => {
  const row = {
    preferred_name: "Fictional", currency: "GHS", timezone: "Africa/Accra", communication_preference: "concise", financial_goals: "",
    telegram_user_id: null, locked_at: null, morning_enabled: true, commute_enabled: true, evening_enabled: true,
    morning_minute: 480, commute_minute: 780, evening_minute: 1140,
  };
  const next = {
    preferredName: "Fictional", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise" as const, financialGoals: "",
    telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true,
    morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00",
  };
  const settings = { projectRef: "synthetic-only" } as never;

  beforeEach(() => {
    mocks.query.mockReset().mockImplementation(async (_settings: unknown, sql: string) => (/select/i.test(sql) && /preferred_name/.test(sql) ? [row] : []));
    mocks.convert.mockReset().mockResolvedValue({ ok: true, converted: 1 });
  });

  it("leaves saved amounts alone when the currency didn't change", async () => {
    expect(await saveAccountSettings(settings, "owner", { ...next, preferredName: "New name" })).toEqual({ ok: true });
    expect(mocks.convert).not.toHaveBeenCalled();
  });

  it("converts everything when the currency changes", async () => {
    expect(await saveAccountSettings(settings, "owner", { ...next, currency: "USD" })).toEqual({ ok: true });
    expect(mocks.convert).toHaveBeenCalledExactlyOnceWith(settings, "owner", "USD");
  });
});
