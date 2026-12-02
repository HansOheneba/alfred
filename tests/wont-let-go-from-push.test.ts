import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

import { takeoverFor } from "@/app/components/checkin-takeover";
import { DASHBOARD_URL } from "@/lib/config";
import { checkinPayload } from "@/lib/notifications/push";

const origin = "https://app.alfred.designtechie.com";
const pending = { slot: "morning", name: "Morning check-in", time: "8:00 AM", text: "Anything to log?", strength: "wont_let_go" as const };

async function tap(data: unknown, action?: string) {
  const source = await readFile(new URL("../public/alfred-push-sw.js", import.meta.url), "utf8");
  const handlers = new Map<string, (event: unknown) => void>();
  const openWindow = vi.fn(async () => null);
  const worker = { location: { origin }, clients: { matchAll: vi.fn(async () => []), openWindow }, registration: { showNotification: vi.fn(async () => undefined) }, navigator: {}, addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler) };
  vm.runInNewContext(source, { self: worker, URL, Object, setTimeout, clearTimeout, fetch: vi.fn() });
  let completed!: Promise<unknown>;
  handlers.get("notificationclick")!({ action, notification: { data, close: vi.fn() }, waitUntil: (promise: Promise<unknown>) => { completed = promise; } });
  await completed;
  return { openWindow, worker, handlers };
}

describe("Won't let go reaches people outside the app", () => {
  it("sends a notification that opens the full-screen check-in", () => {
    const payload = checkinPayload("Anything to log?", "Morning check-in", true);
    expect(payload.notification.navigate).toBe(`${DASHBOARD_URL}/chat?checkin=open`);
    expect(payload.checkin).toEqual({ text: "Anything to log?", title: "Morning check-in", open: true });
    expect(checkinPayload("Anything to log?", "Morning check-in").notification.navigate).toBe(`${DASHBOARD_URL}/chat`);
  });

  it("opens the full-screen check-in when the notification is tapped on Android and desktop", async () => {
    expect((await tap({ kind: "checkin", open: true })).openWindow).toHaveBeenCalledWith(`${origin}/chat?checkin=open`);
    expect((await tap({ kind: "checkin" })).openWindow).toHaveBeenCalledWith(`${origin}/chat`);
    expect((await tap({ kind: "checkin", open: true }, "log")).openWindow).toHaveBeenCalledWith(`${origin}/chat`);
  });

  it("keeps the full-screen flag on the notification it shows", async () => {
    const { worker, handlers } = await tap({ kind: "test" });
    let shown!: Promise<unknown>;
    handlers.get("push")!({ data: { json: () => ({ kind: "checkin", checkin: { text: "Anything to log?", title: "Morning check-in", open: true } }) }, waitUntil: (promise: Promise<unknown>) => { shown = promise; } });
    await shown;
    expect(worker.registration.showNotification).toHaveBeenCalledWith("Morning check-in", expect.objectContaining({ data: { kind: "checkin", open: true } }));
  });

  it("shows the full screen after a tap, even if it was put aside earlier", () => {
    expect(takeoverFor(pending, { seen: true, fromNotification: true })).toEqual(pending);
    expect(takeoverFor(pending, { seen: true, fromNotification: false })).toBeNull();
    expect(takeoverFor(pending, { seen: false, fromNotification: false })).toEqual(pending);
    expect(takeoverFor({ ...pending, strength: "persistent" }, { seen: false, fromNotification: true })).toBeNull();
    expect(takeoverFor(null, { seen: false, fromNotification: true })).toBeNull();
  });
});
