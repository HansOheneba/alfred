import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), pending: vi.fn(), quiet: vi.fn(), skip: vi.fn(), later: vi.fn(), plan: vi.fn(), savePlan: vi.fn(), resume: vi.fn(), refused: vi.fn(async (): Promise<Response | null> => null), log: null as unknown as import("@/lib/accounts/messages").MemoryMessageLog }));
vi.mock("@/lib/web/invited", () => ({ notInvitedResponse: mocks.refused }));
vi.mock("@/lib/supabase/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/supabase/session")>()), getAuthUser: mocks.user }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/reminders/checkin-delivery", () => ({ pendingCheckin: mocks.pending, nothingToLog: mocks.quiet, skipRestOfToday: mocks.skip, checkinsLaterToday: mocks.later }));
vi.mock("@/lib/reminders/comeback-store", () => ({ loadCheckinPlan: mocks.plan, saveCheckinPlan: mocks.savePlan, resumeCheckins: mocks.resume }));
vi.mock("@/lib/accounts/supabase-messages", () => ({ createSupabaseMessageLog: () => mocks.log }));
vi.mock("@/lib/accounts/supabase-directory", () => ({ createSupabaseAccountDirectory: () => ({ loadOwner: async () => ({ profileId: "00000000-0000-4000-8000-0000000000e5", currency: "GHS", timezone: "Africa/Accra" }) }) }));
vi.mock("@/lib/supabase/finance-store", () => ({ createSupabaseFinanceStore: () => ({ listTransactions: async () => [] }) }));

import { GET, POST } from "@/app/api/checkins/route";
import { MemoryMessageLog } from "@/lib/accounts/messages";

// A synthetic person; nothing reaches a real account.
const user = { id: "00000000-0000-4000-8000-0000000000e5" };
const post = (body: unknown, origin = "https://alfred.example") =>
  new Request("https://alfred.example/api/checkins", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue(user);
  mocks.quiet.mockResolvedValue({ date: "2026-11-19", slot: "morning", later: ["commute", "evening"] });
  mocks.skip.mockResolvedValue({ date: "2026-11-19", later: ["commute", "evening"] });
  mocks.later.mockResolvedValue({ date: "2026-11-19", later: ["commute", "evening"] });
  mocks.log = new MemoryMessageLog();
  mocks.plan.mockResolvedValue({ slots: [
    { slot: "morning", enabled: true, minute: 480 }, { slot: "commute", enabled: true, minute: 780 }, { slot: "evening", enabled: true, minute: 1200 },
  ] });
});

describe("/api/checkins", () => {
  it("returns the unanswered check-in, privately", async () => {
    const pending = { slot: "evening", name: "Evening check-in", time: "7:00 PM", text: "Evening check-in. How did today go?", stats: { loggedToday: null, daysCheckedIn: 3, usual: [] } };
    mocks.pending.mockResolvedValueOnce(pending);
    const response = await GET();
    expect(await response.json()).toEqual({ ok: true, pending });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.pending).toHaveBeenCalledWith({}, user.id, expect.any(Date));
  });

  it("records \"Nothing to log\" for the signed-in person only", async () => {
    expect((await POST(post({ answer: "nothing" }))).status).toBe(200);
    expect(mocks.quiet).toHaveBeenCalledWith({}, user.id, expect.any(Date));
  });

  it("leaves the chat alone when answered from the notification", async () => {
    expect((await POST(post({ answer: "nothing" }))).status).toBe(200);
    expect(await mocks.log.listRecent(user.id, 10)).toEqual([]);
  });

  it("answers in the chat from the full-screen check-in, then asks about later check-ins", async () => {
    expect((await POST(post({ answer: "nothing", chat: true }))).status).toBe(200);
    expect((await mocks.log.listRecent(user.id, 10)).map((message) => message.body)).toEqual([
      "Nothing to log", "All right, nothing today.", "Should I still check in this afternoon and this evening?",
    ]);
  });

  it("skips the rest of today on No, and keeps them on Yes", async () => {
    expect((await POST(post({ answer: "skip" }))).status).toBe(200);
    expect(mocks.skip).toHaveBeenCalledWith({}, user.id, expect.any(Date));
    expect((await POST(post({ answer: "keep" }))).status).toBe(200);
    expect(mocks.later).toHaveBeenCalledWith({}, user.id, expect.any(Date));
    expect((await mocks.log.listRecent(user.id, 10)).map((message) => message.body)).toEqual([
      "No, skip today", "Okay, no more check-ins today.", "Yes", "Okay, I’ll check in this afternoon and this evening.",
    ]);
  });

  it("moves to once a day, in the evening, on \"Fewer check-ins\" and says so in chat", async () => {
    expect((await POST(post({ answer: "fewer" }))).status).toBe(200);
    expect(mocks.savePlan).toHaveBeenCalledWith({}, user.id, { slots: [
      { slot: "morning", enabled: false, minute: 480 }, { slot: "commute", enabled: false, minute: 780 }, { slot: "evening", enabled: true, minute: 1200 },
    ] });
    expect((await mocks.log.listRecent(user.id, 10)).map((message) => [message.role, message.body])).toEqual([["assistant", "Okay, I’ll only check in in the evening now."]]);
  });

  it("starts the ladder over on \"Keep checking in\"", async () => {
    expect((await POST(post({ answer: "resume" }))).status).toBe(200);
    expect(mocks.resume).toHaveBeenCalledWith({}, user.id, expect.any(Date));
  });

  it("starts fresh tomorrow on \"Yes, start Monday\": once a day in the evening, none more tonight", async () => {
    expect((await POST(post({ answer: "fresh" }))).status).toBe(200);
    expect(mocks.savePlan).toHaveBeenCalledWith({}, user.id, { slots: [
      { slot: "morning", enabled: false, minute: 480 }, { slot: "commute", enabled: false, minute: 780 }, { slot: "evening", enabled: true, minute: 1200 },
    ] });
    expect(mocks.skip).toHaveBeenCalledWith({}, user.id, expect.any(Date));
    expect((await mocks.log.listRecent(user.id, 10)).map((message) => message.body)).toEqual(["Yes, start Monday", "Okay. From tomorrow, I’ll check in once, in the evening."]);
  });

  it("refuses other sites, signed-out people and other answers", async () => {
    expect((await POST(post({ answer: "nothing" }, "https://elsewhere.example"))).status).toBe(403);
    mocks.user.mockResolvedValueOnce(null);
    expect((await POST(post({ answer: "nothing" }))).status).toBe(401);
    expect((await POST(post({ answer: "everything" }))).status).toBe(400);
    mocks.user.mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);
    expect(mocks.quiet).not.toHaveBeenCalled();
  });

  it("refuses someone signed in who was never invited", async () => {
    mocks.user.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000009" });
    mocks.refused.mockResolvedValueOnce(Response.json({ ok: false }, { status: 403 }));
    const response = await POST(new Request("https://alfred.test/api/checkins", { method: "POST", headers: { origin: "https://alfred.test", "content-type": "application/json" }, body: JSON.stringify({ answer: "nothing" }) }));
    expect(response.status).toBe(403);
    expect(mocks.quiet).not.toHaveBeenCalled();
  });
});
