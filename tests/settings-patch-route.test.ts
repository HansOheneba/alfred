import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), query: vi.fn(), convert: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.user }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: { url: "fictional-only" } }) }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/money/convert", () => ({ convertSavedMoney: mocks.convert }));
vi.mock("@/lib/reminders/budget-alerts", () => ({ loadBudgetAlerts: async () => true }));
vi.mock("@/lib/email/news", () => ({ loadNewsEmails: async () => false }));
vi.mock("@/lib/milestones/store", () => ({ loadMilestonesOn: async () => true }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

import { PATCH } from "@/app/api/settings/route";

const OWNER = "00000000-0000-4000-8000-0000000000e5";
const MORNING_RULE = "Morning is before noon, afternoon is 12 to 4 PM, and evening is after 5 PM.";

/** One synthetic person's saved settings, changed by the route's own update queries. */
let row: Record<string, unknown>;
const updates = () => mocks.query.mock.calls.filter(([, sql]) => /^\s*update/.test(String(sql)));
const patch = (value: unknown) =>
  new Request("https://alfred.example/api/settings", { method: "PATCH", headers: { authorization: "Bearer fictional", "content-type": "application/json" }, body: JSON.stringify(value) });

beforeEach(() => {
  vi.clearAllMocks();
  row = {
    preferred_name: "Ama", currency: "GHS", timezone: "Africa/Accra", communication_preference: "detailed", financial_goals: "Save for a car",
    telegram_user_id: "123456", locked_at: null, morning_enabled: false, commute_enabled: false, evening_enabled: true,
    morning_minute: 480, commute_minute: 780, evening_minute: 1170,
  };
  mocks.user.mockResolvedValue({ id: OWNER, email: "ama@example.invalid", hasPassword: false });
  mocks.convert.mockResolvedValue({ ok: true, converted: 3 });
  mocks.query.mockImplementation(async (_settings: unknown, sql: string, params: unknown[]) => {
    if (/telegram_ready/.test(sql)) return [{ id: OWNER, telegram_ready: true, conversation_ready: true, reminders_ready: true }];
    if (/select p\.preferred_name/.test(sql)) return [{ ...row }];
    if (/update public\.profiles/.test(sql)) {
      const [, preferred_name, currency, timezone, communication_preference, financial_goals] = params;
      Object.assign(row, { preferred_name, currency, timezone, communication_preference, financial_goals });
    }
    if (/update public\.reminder_preferences/.test(sql)) {
      const [, morning_enabled, commute_enabled, evening_enabled, morning_minute, commute_minute, evening_minute] = params;
      Object.assign(row, { morning_enabled, commute_enabled, evening_enabled, morning_minute, commute_minute, evening_minute });
    }
    return [];
  });
});

describe("PATCH /api/settings", () => {
  it("changes only what the app sent, keeps everything else, and answers as GET does", async () => {
    const response = await PATCH(patch({ preferredName: " Kofi ", morningEnabled: true, morningTime: "06:45" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      ok: true,
      ownerId: OWNER,
      settings: {
        name: "Kofi", email: "ama@example.invalid", hasPassword: false, currency: "GHS", timezone: "Africa/Accra",
        checkins: { morning: { on: true, time: "06:45" }, commute: { on: false, time: "13:00" }, evening: { on: true, time: "19:30" } },
        budgetAlerts: true, newsEmails: false, milestones: true,
      },
    });
    expect(row).toMatchObject({ communication_preference: "detailed", financial_goals: "Save for a car", timezone: "Africa/Accra", commute_minute: 780, evening_minute: 1170 });
    expect(mocks.convert).not.toHaveBeenCalled();
  });

  it("moves saved money into a new currency, as Settings on the web does", async () => {
    const body = await (await PATCH(patch({ currency: "usd" }))).json();
    expect(mocks.convert).toHaveBeenCalledWith({ url: "fictional-only" }, OWNER, "USD");
    expect(body.settings.currency).toBe("USD");
  });

  it("keeps the old currency, and says why, when the money can't be moved", async () => {
    mocks.convert.mockResolvedValue({ ok: false, text: "Couldn’t get today’s rate for USD. Nothing was changed." });
    const response = await PATCH(patch({ currency: "USD" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, text: "Couldn’t get today’s rate for USD. Nothing was changed." });
    expect(updates()).toEqual([]);
  });

  it("refuses a check-in time outside its part of the day in the server's own words", async () => {
    const response = await PATCH(patch({ morningTime: "13:00" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, text: MORNING_RULE });
    expect(updates()).toEqual([]);
  });

  it.each([[{ timezone: "Europe/London" }], [{ financialGoals: "" }], [{ preferredName: "Kofi", telegramUserId: "1" }], [{}], [{ morningEnabled: "yes" }]])(
    "refuses %j before reading anything",
    async (value) => {
      const response = await PATCH(patch(value));
      expect(response.status).toBe(400);
      expect(mocks.query).not.toHaveBeenCalled();
    },
  );

  it("asks someone signed out to sign in, before reading anything", async () => {
    mocks.user.mockResolvedValue(null);
    expect((await PATCH(patch({ preferredName: "Kofi" }))).status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
