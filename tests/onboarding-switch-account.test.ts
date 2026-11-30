import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));

const { signOutHere } = await import("@/app/onboarding/onboarding-flow");

const client = (signOut: () => Promise<{ error: unknown }>) => {
  const spy = vi.fn(signOut);
  return { spy, client: { auth: { signOut: spy } } };
};

describe("I already have an account", () => {
  it("signs out in this browser only, leaving other devices signed in", async () => {
    const { spy, client: c } = client(async () => ({ error: null }));
    await expect(signOutHere(c)).resolves.toBe(true);
    expect(spy).toHaveBeenCalledWith({ scope: "local" });
  });

  it("reports a failed sign-out so the screen stays put", async () => {
    await expect(signOutHere(client(async () => ({ error: new Error("network") })).client)).resolves.toBe(false);
    await expect(signOutHere(client(async () => { throw new Error("offline"); }).client)).resolves.toBe(false);
  });
});
