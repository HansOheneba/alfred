import { describe, expect, it, vi } from "vitest";

import { createPush, tabForPush, type PushPermission } from "../apps/mobile/src/lib/push-phone";

const AMA = "0b6a3b3e-6c1f-4a53-9d8e-5c0a2f7d1a11", KOFI = "5f0c2b8e-1d34-4a7c-8f21-7f7a7c0e9b22", INSTALL = "c0a1f7de-9a3b-4b61-8a55-2b9f3e6d4c33";

function phone(permission: PushPermission = "undetermined", answer: PushPermission = "granted") {
  const kept = new Map<string, string>();
  const now = { permission, token: "aa", online: true };
  const request = vi.fn<(method: "POST" | "DELETE", ownerId: string, body: object) => Promise<boolean>>(async () => { if (!now.online) throw new Error("offline"); return true; });
  const ask = vi.fn(async () => (now.permission = answer));
  const unregister = vi.fn(async () => undefined), clear = vi.fn(async () => undefined);
  const push = createPush({
    permission: async () => now.permission, ask, token: async () => now.token, unregister, clear, newId: () => INSTALL, environment: "production", request,
    store: { get: async (key) => kept.get(key) ?? null, set: async (key, value) => void kept.set(key, value), remove: async (key) => void kept.delete(key) },
  });
  return { push, now, request, ask, unregister, clear };
}

describe("notifications on this iPhone", () => {
  it("is off until they turn it on, then asks once and saves the phone", async () => {
    const { push, ask, request } = phone();
    expect(await push.state(AMA)).toBe("off");
    expect(await push.turnOn(AMA)).toEqual({ state: "allowed", connected: true });
    expect(request).toHaveBeenCalledExactlyOnceWith("POST", AMA, { installId: INSTALL, token: "aa", environment: "production" });
    await push.turnOn(AMA);
    expect(ask).toHaveBeenCalledOnce();
  });

  it("says blocked when they refuse, and connects once they allow it in the iPhone's Settings", async () => {
    const { push, now, request } = phone("undetermined", "denied");
    expect(await push.turnOn(AMA)).toEqual({ state: "blocked", connected: false });
    expect(request).not.toHaveBeenCalled();
    now.permission = "granted";
    expect(await push.refresh(AMA)).toEqual({ state: "allowed", connected: true });
  });

  it("only tells the server when the token changes", async () => {
    const { push, request } = phone();
    await push.turnOn(AMA);
    await push.refresh(AMA);
    await push.refresh(AMA, "aa");
    expect(request).toHaveBeenCalledOnce();
    await push.refresh(AMA, "bb");
    expect(request).toHaveBeenLastCalledWith("POST", AMA, expect.objectContaining({ token: "bb" }));
  });

  it("tries again later when Alfred can't be reached", async () => {
    const { push, now } = phone();
    now.online = false;
    expect(await push.turnOn(AMA)).toEqual({ state: "allowed", connected: false });
    now.online = true;
    expect(await push.refresh(AMA)).toEqual({ state: "allowed", connected: true });
  });

  it("stays off after they turn it off, though the iPhone still allows it", async () => {
    const { push, request, unregister } = phone();
    await push.turnOn(AMA);
    expect(await push.turnOff(AMA)).toEqual({ state: "off", connected: false });
    expect(request).toHaveBeenLastCalledWith("DELETE", AMA, { installId: INSTALL });
    expect(unregister).toHaveBeenCalledOnce();
    expect(await push.refresh(AMA)).toEqual({ state: "off", connected: false });
  });

  it("stops at sign-out even offline, doesn't sign the next person up, and comes back for the first", async () => {
    const { push, now, request, unregister, clear } = phone();
    await push.turnOn(AMA);
    now.online = false;
    await push.leave(AMA);
    expect(unregister).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
    now.online = true;
    request.mockClear();
    expect(await push.refresh(KOFI)).toEqual({ state: "off", connected: false });
    expect(request).not.toHaveBeenCalled();
    expect(await push.refresh(AMA)).toEqual({ state: "allowed", connected: true });
  });

  it("removes a phone that was still being saved when they signed out", async () => {
    const { push, request } = phone();
    const saving = push.turnOn(AMA), leaving = push.leave(AMA);
    await Promise.all([saving, leaving]);
    expect(request.mock.calls.map(([method]) => method)).toEqual(["POST", "DELETE"]);
  });
});

describe("tapping a notification", () => {
  it.each([["/chat?checkin=open", "/"], ["/chat?payment=x", "/"], ["/activity?payment=x", "/activity"], ["/budgets", "/budgets"], ["/dashboard", "/dashboard"], ["/settings", "/settings"], ["https://evil.example", "/"]])("%s opens %s", (path, tab) => {
    expect(tabForPush({ path })).toBe(tab);
  });
  it("opens Chat when there's nothing to go on", () => {
    expect([undefined, null, {}, { path: 5 }].map(tabForPush)).toEqual(["/", "/", "/", "/"]);
  });
});
