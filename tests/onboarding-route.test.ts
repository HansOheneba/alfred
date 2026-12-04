import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  openAccount: vi.fn(),
  openOwnerProfile: vi.fn(),
  save: vi.fn(),
  status: vi.fn(),
  covered: vi.fn(),
  redirect: vi.fn((to: string) => { throw Object.assign(new Error("redirect"), { to }); }),
}));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.user }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/accounts/settings-store", () => ({ openAccount: mocks.openAccount, openOwnerProfile: mocks.openOwnerProfile }));
vi.mock("@/lib/onboarding/store", () => ({ saveOnboarding: mocks.save, loadOnboardingStatus: mocks.status }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/announcements/store", () => ({ coveredByOnboarding: mocks.covered }));

import { GET, POST } from "@/app/api/onboarding/route";
import { signedInAccount } from "@/app/signed-in";

// A synthetic person; nothing here reaches a real account.
const user = { id: "00000000-0000-4000-8000-0000000000c3" };
const body = {
  preferredName: "Ama",
  incomeBracket: "2k_5k",
  incomeAmount: null,
  moneyPlaces: ["cash"],
  investChoice: "no",
  budgets: ["transport"],
  checkIns: { morning: { enabled: true, time: "08:00" }, afternoon: { enabled: true, time: "13:00" }, evening: { enabled: true, time: "19:00" } },
  reminderStrength: "persistent",
};
const post = (value: unknown, origin = "https://alfred.example") =>
  new Request("https://alfred.example/api/onboarding", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(value) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue(user);
  mocks.openAccount.mockResolvedValue("ready");
  mocks.save.mockResolvedValue({ tracked: ["Transport"] });
});

describe("POST /api/onboarding", () => {
  it("saves valid answers for the signed-in person", async () => {
    const response = await POST(post(body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, tracked: ["Transport"] });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ ownerId: user.id, answers: body }));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("tells Something new that onboarding showed this device its features, so they aren't announced again", async () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)";
    const request = new Request("https://alfred.example/api/onboarding", { method: "POST", headers: { origin: "https://alfred.example", "content-type": "application/json", "user-agent": iphone }, body: JSON.stringify(body) });
    expect((await POST(request)).status).toBe(200);
    expect(mocks.covered).toHaveBeenCalledWith(expect.anything(), user.id, { userAgent: iphone, bankTextsOn: true }, expect.any(Date));
  });

  it("refuses other sites, signed-out people, uninvited people and bad answers", async () => {
    expect((await POST(post(body, "https://elsewhere.example"))).status).toBe(403);

    mocks.user.mockResolvedValueOnce(null);
    expect((await POST(post(body))).status).toBe(401);

    mocks.openAccount.mockResolvedValueOnce("not_invited");
    expect((await POST(post(body))).status).toBe(403);

    const bad = await POST(post({ ...body, moneyPlaces: [] }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ ok: false, text: "Some answers are missing. Go back and check them." });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("says so when saving fails", async () => {
    mocks.save.mockRejectedValueOnce(new Error("synthetic outage"));
    const response = await POST(post(body));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, text: "Alfred couldn't save that. Try again." });
  });
});

describe("GET /api/onboarding", () => {
  it("tells the tab bar whether onboarding is done, and nothing about investing", async () => {
    mocks.status.mockResolvedValueOnce({ onboarded: true, currency: "GHS" });
    expect(await (await GET()).json()).toEqual({ ok: true, onboarded: true });
    mocks.status.mockResolvedValueOnce({ onboarded: false, currency: "GHS" });
    expect(await (await GET()).json()).toEqual({ ok: true, onboarded: false });
    mocks.user.mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);
  });
});

describe("signedInAccount", () => {
  const profile = (setup?: { onboarded: boolean }) => ({ profileId: user.id, currency: "GHS", timezone: "Africa/Accra", preferredName: "Ama", ...(setup ? { setup: { incomeBracket: null, incomeAmount: null, moneyPlaces: [], investChoice: null, ...setup } } : {}) });

  it("sends people who haven't onboarded to onboarding", async () => {
    mocks.openOwnerProfile.mockResolvedValue(profile({ onboarded: false }));
    await expect(signedInAccount()).rejects.toMatchObject({ to: "/onboarding" });
  });

  it("lets the onboarding page itself and onboarded people through", async () => {
    mocks.openOwnerProfile.mockResolvedValue(profile({ onboarded: false }));
    expect(await signedInAccount({ onboarding: true })).toMatchObject({ kind: "ready" });
    mocks.openOwnerProfile.mockResolvedValue(profile({ onboarded: true }));
    expect(await signedInAccount()).toMatchObject({ kind: "ready" });
    // Profiles loaded without onboarding facts are treated as onboarded.
    mocks.openOwnerProfile.mockResolvedValue(profile());
    expect(await signedInAccount()).toMatchObject({ kind: "ready" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
