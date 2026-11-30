import { beforeEach, describe, expect, it, vi } from "vitest";

import { googleSignInError, googleSignInOn } from "@/lib/auth/google";

const auth = {
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(),
};
const openAccount = vi.fn();

vi.mock("@/lib/supabase/session", () => ({ createSupabaseServerClient: async () => ({ auth }) }));
vi.mock("@/lib/accounts/settings-store", () => ({ openAccount: (...args: unknown[]) => openAccount(...args) }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: { url: "x" } }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

const { GET } = await import("@/app/auth/callback/route");

const callback = async (query: string) => {
  const response = await GET(new Request(`https://alfred.test/auth/callback${query}`));
  return new URL(response.headers.get("location") ?? "").pathname + new URL(response.headers.get("location") ?? "").search;
};

describe("Continue with Google", () => {
  it("shows only when switched on", () => {
    expect(googleSignInOn("on")).toBe(true);
    expect(googleSignInOn(" ON ")).toBe(true);
    expect(googleSignInOn(undefined)).toBe(false);
    expect(googleSignInOn("1")).toBe(false);
  });

  it("explains why someone was sent back", () => {
    expect(googleSignInError("not-invited")).toBeNull();
    expect(googleSignInError("google")).toMatch(/Google/);
    expect(googleSignInError("other")).toBeNull();
    expect(googleSignInError(null)).toBeNull();
  });
});

describe("sign-in callback", () => {
  beforeEach(() => {
    auth.exchangeCodeForSession.mockReset();
    auth.signOut.mockReset();
    openAccount.mockReset();
  });

  it("lets an existing person in", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { user: { id: "u1", email: "friend@example.com" } }, error: null });
    openAccount.mockResolvedValue(undefined);
    expect(await callback("?code=abc")).toBe("/");
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("lets someone new in and opens their account", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { user: { id: "u2", email: "stranger@example.com" } }, error: null });
    openAccount.mockResolvedValue(undefined);
    expect(await callback("?code=abc")).toBe("/");
    expect(openAccount).toHaveBeenCalledOnce();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("sends people back when Google refuses or they cancel", async () => {
    expect(await callback("?error=access_denied&error_description=cancelled")).toBe("/login?error=google");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("sends people back when the code can't be exchanged", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: { message: "bad code" } });
    expect(await callback("?code=old")).toBe("/login?error=google");
  });

  it("still lets them in if opening the account fails for a moment", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { user: { id: "u1", email: "friend@example.com" } }, error: null });
    openAccount.mockRejectedValue(new Error("pool busy"));
    expect(await callback("?code=abc")).toBe("/");
  });
});
