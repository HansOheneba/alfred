import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  allow: vi.fn(),
  gate: vi.fn(),
}));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { allow = mocks.allow; } }));

import { sendInvite } from "@/app/invite/[token]/actions";
import { POST as requestCode } from "@/app/api/auth/otp/route";
import { findInvite, NOT_INVITED } from "@/lib/auth/invites";
import { buildInviteMessage } from "@/lib/email/invite-template";
import { FIND_BY_TOKEN, inviteLink, INVITED_FROM_WAITLIST, isInviteToken, MARK_INVITED } from "@/lib/waitlist/invite";

const TOKEN = "b".repeat(64);

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
  mocks.allow.mockResolvedValue(true);
  mocks.gate.mockResolvedValue({ kind: "member", memberId: "00000000-0000-4000-8000-0000000000f1" });
});

describe("invite links", () => {
  it("only accepts the tokens the waitlist makes", () => {
    expect(isInviteToken(TOKEN)).toBe(true);
    for (const value of ["", "b".repeat(63), "B".repeat(64), `${"b".repeat(63)}g`, "../signup"]) expect(isInviteToken(value)).toBe(false);
    expect(inviteLink(TOKEN)).toBe(`https://app.alfred.designtechie.com/invite/${TOKEN}`);
  });

  it("reads and marks by token, never by email", () => {
    expect(FIND_BY_TOKEN).toMatch(/where invite_token = \$1/);
    expect(MARK_INVITED).toMatch(/where invite_token = \$1 and invited_at is null/);
  });

  it("sends a short personal note that opens sign-up, so Gmail keeps it out of Promotions", async () => {
    const email = await buildInviteMessage("ama@example.com");
    expect(email.subject).toBe("Your Alfred account is ready");
    expect(email.html).toContain('href="https://app.alfred.designtechie.com/signup"');
    expect(email.html).toContain("Open Alfred");
    expect(email.html).toContain("https://app.alfred.designtechie.com/email/alfred.png");
    expect(email.html).toContain("ama@example.com");
    expect(email.html).toContain("You’re off the waitlist.");
    expect(email.html).toContain("Just reply to this email");
    expect(email.html).not.toMatch(/beta|Spent 40 on lunch|Just tell Alfred/i);
    expect(email.html).not.toMatch(/<!--(?!\[if)/);
    expect(email.text).toContain("Sign in with ama@example.com and start telling Alfred");
    expect(email.text).toContain("https://app.alfred.designtechie.com/signup");
  });

  it("escapes the address", async () => {
    const email = await buildInviteMessage("a<b>@example.com");
    expect(email.html).not.toContain("a<b>@example.com");
  });
});

describe("Send invite", () => {
  it("lets them in and emails them once", async () => {
    mocks.query.mockResolvedValueOnce([{ email: "ama@example.com" }]);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await sendInvite(TOKEN)).toEqual({ kind: "sent", email: "ama@example.com" });
    expect(mocks.query).toHaveBeenCalledWith({ host: "db.example" }, MARK_INVITED, [TOKEN]);
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.to).toEqual(["ama@example.com"]);
    expect(body.subject).toBe("Your Alfred account is ready");
    expect(body.html).toContain("ama@example.com");

    fetchSpy.mockClear();
    mocks.query.mockResolvedValueOnce([]);
    expect(await sendInvite(TOKEN)).toEqual({ kind: "already" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("still lets them in when the email fails, and says so", async () => {
    mocks.query.mockResolvedValueOnce([{ email: "ama@example.com" }]);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 500 }));
    expect(await sendInvite(TOKEN)).toEqual({ kind: "not_emailed", email: "ama@example.com" });
    fetchSpy.mockRestore();
  });

  it("only works for a signed-in team member, so a forwarded alert can't let anyone in", async () => {
    for (const gate of ["signed_out", "not_member"]) {
      mocks.gate.mockResolvedValueOnce({ kind: gate });
      expect(await sendInvite(TOKEN)).toEqual({ kind: "error", text: "This invite link doesn’t work." });
    }
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("turns away a made-up link without touching the database", async () => {
    expect(await sendInvite("nope")).toEqual({ kind: "error", text: "This invite link doesn’t work." });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("hides database errors", async () => {
    mocks.query.mockRejectedValueOnce(new Error("connection refused at db.internal"));
    const result = await sendInvite(TOKEN);
    expect(result.kind).toBe("error");
    expect(JSON.stringify(result)).not.toContain("db.internal");
  });
});

describe("who may sign up", () => {
  it("lets in someone invited from the waitlist", async () => {
    const lookup = vi.fn().mockResolvedValue(true);
    expect(await findInvite(" Ama@Example.com ", lookup)).toEqual({ email: "ama@example.com" });
    expect(lookup).toHaveBeenCalledWith("ama@example.com");
  });

  it("keeps out everyone else", async () => {
    expect(await findInvite("someone@example.com", async () => false)).toBeNull();
    expect(await findInvite(null, async () => true)).toBeNull();
  });

  const signUp = (email: string) =>
    requestCode(new Request("https://app.example/api/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, mode: "sign-up" }) }));

  it("sends no sign-up code to someone not invited", async () => {
    mocks.query.mockResolvedValueOnce([]);
    const response = await signUp("someone@example.com");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, text: NOT_INVITED });
    expect(mocks.query).toHaveBeenCalledWith({ host: "db.example" }, INVITED_FROM_WAITLIST, ["someone@example.com"]);
  });

  it("gets past the invite check for someone invited from the waitlist", async () => {
    mocks.query.mockResolvedValueOnce([{ "?column?": 1 }]);
    const response = await signUp("ama@example.com");
    // Past the invite check; sign-in itself isn't configured in this test.
    expect(response.status).not.toBe(403);
  });

  it("fails closed when the waitlist can't be read", async () => {
    mocks.query.mockRejectedValueOnce(new Error("down"));
    const response = await signUp("ama@example.com");
    expect(response.status).toBe(500);
  });
});
