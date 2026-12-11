import { describe, expect, it, vi } from "vitest";

import { badgeText, createUnread } from "../apps/mobile/src/lib/unread";

const OWNER = "0b6a3b3e-6c1f-4a53-9d8e-5c0a2f7d1a11";
const PRESENCE = "5f0c2b8e-1d34-4a7c-8f21-7f7a7c0e9b22";
const MESSAGE = "c0a1f7de-9a3b-4b61-8a55-2b9f3e6d4c33";
const counted = (unreadCount: number, initialized = true) => ({ ok: true, ownerId: OWNER, initialized, unreadCount });

function setup(...answers: unknown[]) {
  const request = vi.fn<(method: "GET" | "POST", body?: object) => Promise<unknown>>(async () => { const next = answers.shift(); if (next instanceof Error) throw next; return next; });
  const show = vi.fn();
  return { request, show, unread: createUnread({ ownerId: OWNER, presenceId: PRESENCE, request, show }) };
}

describe("the unread count", () => {
  it("shows what the server counts, and starts counting on a first visit", async () => {
    const { request, show, unread } = setup(counted(0, false), counted(0));
    await unread.load();
    expect(request.mock.calls).toEqual([["GET", undefined], ["POST", { op: "initialize" }]]);
    expect(show).toHaveBeenLastCalledWith(0);
  });

  it.each([["an unreachable server", new Error("offline")], ["a refusal", { ok: false }], ["someone else's count", { ...counted(9), ownerId: PRESENCE }], ["a count that isn't one", counted(-1)]])("keeps the known count after %s", async (_, answer) => {
    const { show, unread } = setup(counted(3), answer);
    await unread.load();
    await unread.load();
    expect(show.mock.calls).toEqual([[3]]);
  });

  it("ignores an answer that arrives after a newer one", async () => {
    const waiting: ((value: unknown) => void)[] = [];
    const show = vi.fn();
    const unread = createUnread({ ownerId: OWNER, presenceId: PRESENCE, show, request: () => new Promise((resolve) => waiting.push(resolve)) });
    const slow = unread.load();
    const read = unread.seen(MESSAGE);
    waiting[1](counted(0));
    await read;
    waiting[0](counted(4));
    await slow;
    expect(show.mock.calls).toEqual([[0]]);
  });

  it("shows 99+ past 99", () => {
    expect([badgeText(1), badgeText(99), badgeText(100)]).toEqual(["1", "99", "99+"]);
  });
});

describe("read receipts", () => {
  it("says what's been seen once, and that the conversation was left", async () => {
    const { request, unread } = setup(counted(0), counted(0), counted(0));
    await unread.seen(MESSAGE);
    await unread.seen(MESSAGE);
    unread.left();
    unread.left();
    expect(request.mock.calls).toEqual([
      ["POST", { op: "read", messageId: MESSAGE, presenceId: PRESENCE, active: true }],
      ["POST", { op: "read", messageId: null, presenceId: PRESENCE, active: false }],
    ]);
  });

  it("tries again after a receipt that didn't get through", async () => {
    const { request, unread } = setup(new Error("offline"), counted(0));
    await unread.seen(MESSAGE);
    await unread.seen(MESSAGE);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("never sends an id the server can't know, such as a message still on its way", async () => {
    const { request, unread } = setup();
    await unread.seen("ios_abc");
    unread.left();
    expect(request).not.toHaveBeenCalled();
  });
});
