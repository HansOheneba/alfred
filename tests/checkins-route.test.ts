import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), pending: vi.fn(), quiet: vi.fn(), refused: vi.fn(async (): Promise<Response | null> => null) }));
vi.mock("@/lib/web/invited", () => ({ notInvitedResponse: mocks.refused }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.user }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/reminders/checkin-delivery", () => ({ pendingCheckin: mocks.pending, nothingToLog: mocks.quiet }));

import { GET, POST } from "@/app/api/checkins/route";

// A synthetic person; nothing reaches a real account.
const user = { id: "00000000-0000-4000-8000-0000000000e5" };
const post = (body: unknown, origin = "https://alfred.example") =>
  new Request("https://alfred.example/api/checkins", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue(user);
  mocks.quiet.mockResolvedValue(undefined);
});

describe("/api/checkins", () => {
  it("returns the unanswered check-in, privately", async () => {
    const pending = { slot: "evening", name: "Evening check-in", time: "7:00 PM", text: "Evening check-in. How did today go?", strength: "wont_let_go" };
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
