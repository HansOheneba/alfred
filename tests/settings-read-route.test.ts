import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), open: vi.fn(), account: vi.fn(), alerts: vi.fn(), news: vi.fn(), milestones: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.user }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: { url: "fictional-only" } }) }));
vi.mock("@/lib/accounts/settings-store", () => ({ openAccount: mocks.open, loadAccountSettings: mocks.account, saveAccountSettings: vi.fn() }));
vi.mock("@/lib/reminders/budget-alerts", () => ({ loadBudgetAlerts: mocks.alerts }));
vi.mock("@/lib/email/news", () => ({ loadNewsEmails: mocks.news }));
vi.mock("@/lib/milestones/store", () => ({ loadMilestonesOn: mocks.milestones }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

import { GET } from "@/app/api/settings/route";

const OWNER = "fictional-settings-owner";
const account = {
  preferredName: " Ama ", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise", financialGoals: "fictional goals",
  telegramUserId: "123456", telegramLocked: true, morningEnabled: false, commuteEnabled: false, eveningEnabled: true,
  morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:30",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: OWNER, email: "ama@example.com", hasPassword: false });
  mocks.open.mockResolvedValue("ready");
  mocks.account.mockResolvedValue(account);
  mocks.alerts.mockResolvedValue(true);
  mocks.news.mockResolvedValue(false);
  mocks.milestones.mockResolvedValue(true);
});

describe("GET /api/settings", () => {
  it("answers what the Settings tab shows, never cached, and nothing about Telegram", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      ok: true,
      ownerId: OWNER,
      settings: {
        name: "Ama", email: "ama@example.com", hasPassword: false, currency: "GHS", timezone: "Africa/Accra",
        checkins: { morning: { on: false, time: "08:00" }, commute: { on: false, time: "13:00" }, evening: { on: true, time: "19:30" } },
        budgetAlerts: true, newsEmails: false, milestones: true,
      },
    });
    expect(mocks.account).toHaveBeenCalledWith({ url: "fictional-only" }, OWNER);
  });

  it("asks someone signed out to sign in, before reading anything", async () => {
    mocks.user.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(401);
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.account).not.toHaveBeenCalled();
  });

  it("turns away an account that was never invited", async () => {
    mocks.open.mockResolvedValue("not_invited");
    expect((await GET()).status).toBe(403);
    expect(mocks.account).not.toHaveBeenCalled();
  });

  it("still opens when a switch can't be read, showing it on as the web does", async () => {
    mocks.alerts.mockRejectedValue(new Error("fictional outage"));
    const body = await (await GET()).json();
    expect(body.settings.budgetAlerts).toBe(true);
  });

  it("hides storage details when the settings can't be read", async () => {
    mocks.account.mockRejectedValue(new Error("fictional database detail"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("fictional database detail");
  });
});
