import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headers: new Headers(),
  getClaims: vi.fn(),
}));

vi.mock("next/cache", () => ({ io: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
  headers: async () => mocks.headers,
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getClaims: mocks.getClaims } }),
}));

import { bearerToken, getAuthUser } from "@/lib/supabase/session";

const claims = { sub: "user-1", email: "a@example.com", amr: [{ timestamp: 100 }], user_metadata: {}, app_metadata: {} };

describe("bearerToken", () => {
  it("reads the token from a Bearer header", () => {
    expect(bearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(bearerToken("bearer abc")).toBe("abc");
  });

  it("refuses anything else", () => {
    expect(bearerToken(null)).toBeNull();
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
  });
});

describe("getAuthUser", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    mocks.headers = new Headers({ host: "app.alfred.designtechie.com" });
    mocks.getClaims.mockReset();
  });

  it("uses the session cookie when there is no Authorization header (the web app)", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims } });
    const user = await getAuthUser();
    expect(mocks.getClaims).toHaveBeenCalledWith();
    expect(user?.id).toBe("user-1");
  });

  it("verifies the app's Bearer token instead of the cookie", async () => {
    mocks.headers.set("authorization", "Bearer app-token");
    mocks.getClaims.mockResolvedValue({ data: { claims } });
    const user = await getAuthUser();
    expect(mocks.getClaims).toHaveBeenCalledWith("app-token");
    expect(user).toMatchObject({ id: "user-1", email: "a@example.com", signedInAt: 100 });
  });

  it("signs nobody in when the token is refused (expired or forged)", async () => {
    mocks.headers.set("authorization", "Bearer old-token");
    mocks.getClaims.mockResolvedValue({ data: null, error: new Error("JWT has expired") });
    expect(await getAuthUser()).toBeNull();
  });

  it("does not fall back to the cookie when the Authorization header is malformed", async () => {
    mocks.headers.set("authorization", "Token something");
    mocks.getClaims.mockResolvedValue({ data: { claims } });
    expect(await getAuthUser()).toBeNull();
    expect(mocks.getClaims).not.toHaveBeenCalled();
  });
});
