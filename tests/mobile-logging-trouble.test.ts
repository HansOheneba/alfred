import { describe, expect, it, vi } from "vitest";

import type { Logging } from "../apps/mobile/src/lib/automation-view";
import { badgeCount, createLoggingTrouble, saidWords, threadRows, type LoggingIO, type Said, type SaidRow, type ThreadRow } from "../apps/mobile/src/lib/logging-trouble";
import { rowsOf, type ThreadState } from "../apps/mobile/src/lib/message-view";
import type { ChatMessage } from "../apps/mobile/src/lib/thread";
import type { AutomationStatus, RunResult } from "../apps/mobile/modules/log-with-alfred/state";

const AMA = "owner-ama";
const KOFI = "owner-kofi";
const MINUTE = 60_000;
const NOW = new Date(2026, 11, 26, 18, 40).getTime();
const TEXT_AT = NOW - 90 * MINUTE;

const on = (problem: Extract<Logging, { status: "on" }>["problem"] = null): Logging => ({ status: "on", lastText: null, problem });
const notLinked: Logging = { status: "not_linked", lastText: null };
const linked: AutomationStatus = { hasKey: true, hasRun: true, lastRun: null, pending: 0, needsAi: 0 };
const ran = (result: RunResult, at = TEXT_AT, needsAi = 0): AutomationStatus => ({ ...linked, lastRun: { at, result }, pending: needsAi, needsAi });
const signedOut: AutomationStatus = { ...linked, hasKey: false };
const neverRan: AutomationStatus = { ...linked, hasRun: false };

/** One iPhone and what the server knows. `open` is the app starting for someone, `kept` what stays on the phone. */
function iphone({ logging = on(), phone = linked }: { logging?: Logging; phone?: AutomationStatus } = {}) {
  const kept = new Map<string, string>();
  const world = {
    logging, phone, now: NOW, online: true, signedInAs: AMA, currency: "GHS" as string | null,
    failedAt: { empty: null as string | null, rejected: null as string | null },
  };
  const calls = { server: vi.fn(), currency: vi.fn(), failedAt: vi.fn() };
  const open = (ownerId = AMA, over: Partial<LoggingIO> = {}) =>
    createLoggingTrouble({
      ownerId,
      server: async () => {
        calls.server();
        return world.online ? { ok: true, body: { ownerId: world.signedInAs, banner: false, logging: world.logging, lastPayment: null } } : { ok: false, missing: false, text: "Offline" };
      },
      leaveLastPerson: async () => undefined,
      phone: async () => world.phone,
      setup: () => ({ step: "intro" }),
      currency: async () => (calls.currency(), world.currency),
      failedAt: async () => (calls.failedAt(), world.failedAt),
      allowTexts: async () => void (world.phone = { ...world.phone, needsAi: 0, pending: 0 }),
      remember: { read: () => kept.get(ownerId) ?? null, write: (next) => void kept.set(ownerId, next) },
      now: () => world.now,
      ...over,
    });
  return { world, calls, kept, open };
}

type Store = ReturnType<typeof createLoggingTrouble>;
const words = (store: Store) => { const { said } = store.getState(); return said && saidWords(said); };
async function opened(from: ReturnType<typeof iphone>, ownerId = AMA) {
  const store = from.open(ownerId);
  await store.check();
  return store;
}

describe("what Alfred says when payment texts aren't logged", () => {
  it.each([
    ["a text that came empty", on(), ran("empty"), "Your last payment text reached me empty, so I couldn’t log it.", "Fix it", TEXT_AT],
    ["a key the server turned away", on(), ran("key_rejected"), "I’ve lost touch with your payment texts, so I’m not logging them.", "Fix it", TEXT_AT],
    ["one text waiting for AI", on(), ran("needs_ai", TEXT_AT, 1), "1 payment text is waiting. I need AI to read it.", "Let AI read it", TEXT_AT],
    ["three texts waiting for AI", on(), ran("needs_ai", TEXT_AT, 3), "3 payment texts are waiting. I need AI to read them.", "Let AI read them", TEXT_AT],
    ["texts that came while signed out", on(), signedOut, "I’ve lost touch with your payment texts, so I’m not logging them.", "Fix it", NOW],
  ])("speaks up about %s", async (_, logging, phone, text, button, at) => {
    const store = await opened(iphone({ logging, phone }));
    expect(words(store)).toEqual({ text, button });
    expect(store.getState().said?.failure.at).toBe(at);
  });

  it("speaks at the bottom of the thread, however long ago the text failed, and stays put until a newer one fails", async () => {
    const phone = iphone({ phone: ran("empty") });
    const store = await opened(phone);
    expect(store.getState().said?.at).toBe(NOW);
    phone.world.now += 5 * MINUTE;
    await store.check();
    expect(store.getState().said?.at).toBe(NOW);
    phone.world.phone = ran("empty", NOW + 2 * MINUTE);
    await store.check();
    expect(store.getState().said?.at).toBe(NOW + 5 * MINUTE);
    phone.world.now += 60 * MINUTE;
    expect((await opened(phone)).getState().said?.at).toBe(NOW + 65 * MINUTE);
  });

  it("asks the server for the time when only the server saw it fail", async () => {
    const old = iphone({ logging: on("old_key"), phone: neverRan });
    old.world.failedAt = { empty: null, rejected: new Date(TEXT_AT).toISOString() };
    const again = await opened(old);
    expect(words(again)).toEqual({ text: "Your payment texts aren’t reaching me, so I’m not logging them.", button: "Fix it" });
    expect(again.getState().said?.failure).toEqual({ fix: "again", at: TEXT_AT, clock: "server", texts: 0 });

    const empty = iphone({ logging: on("no_text") });
    empty.world.failedAt = { empty: new Date(TEXT_AT).toISOString(), rejected: null };
    expect((await opened(empty)).getState().said?.failure).toEqual({ fix: "shortcuts", at: TEXT_AT, clock: "server", texts: 0 });
  });

  it("never takes the time of a text that went another way", async () => {
    const store = await opened(iphone({ phone: { ...ran("sent"), hasKey: false } }));
    expect(store.getState().said?.failure).toEqual({ fix: "reconnect", at: NOW, clock: "phone", texts: 0 });
  });

  it("says nothing while logging works, is off, or can't be used yet", async () => {
    for (const from of [iphone({ phone: ran("sent") }), iphone({ logging: { status: "not_set_up" } }), iphone({ logging: notLinked, phone: linked })]) {
      expect((await opened(from)).getState()).toEqual({ said: null, unseen: false });
      expect(from.calls.currency).not.toHaveBeenCalled();
      expect(from.calls.failedAt).not.toHaveBeenCalled();
    }
    const naira = iphone({ phone: ran("empty") });
    naira.world.currency = "NGN";
    expect((await opened(naira)).getState().said).toBeNull();
  });

  it("shows nothing for a check that failed, and keeps what it knew", async () => {
    const phone = iphone({ phone: ran("empty") });
    phone.world.online = false;
    const store = await opened(phone);
    expect(store.getState().said).toBeNull();
    phone.world.online = true;
    await store.checkIfOlderThan(30_000);
    expect(store.getState().said?.state).toBe("open");
    phone.world.online = false;
    await store.check();
    expect(store.getState().said?.state).toBe("open");
  });

  it("asks once when two pages want to know, and learns from what another page read", async () => {
    const phone = iphone({ phone: ran("empty") });
    const store = phone.open();
    const { server } = await store.read("GHS");
    expect(server.ok && server.body.banner).toBe(false);
    await store.arrive();
    await store.checkIfOlderThan(30_000);
    expect(store.getState().said?.failure.fix).toBe("shortcuts");
    expect(phone.calls.server).toHaveBeenCalledTimes(1);
    expect(phone.calls.currency).not.toHaveBeenCalled();
  });

  it("shares an answer from a moment ago with the Dashboard, but reads afresh for Settings and after a failure", async () => {
    const phone = iphone({ phone: ran("sent") });
    const store = phone.open();
    await store.arrive();
    expect((await store.glance()).server.ok).toBe(true);
    expect(phone.calls.server).toHaveBeenCalledTimes(1);
    await store.read();
    phone.world.now += 2 * MINUTE;
    await store.glance();
    expect(phone.calls.server).toHaveBeenCalledTimes(3);
    phone.world.online = false;
    await store.check();
    phone.world.online = true;
    expect((await store.glance()).server.ok).toBe(true);
  });

  it.each([["broken", ran("empty"), ran("sent"), undefined], ["working", ran("sent"), ran("empty"), "open"]] as const)("goes by the newest check when an older one that found it %s comes in late", async (_, older, newer, state) => {
    const phone = iphone({ phone: older });
    const waiting: (() => void)[] = [];
    const store = phone.open(AMA, { phone: () => { const seen = phone.world.phone; return new Promise((resolve) => waiting.push(() => resolve(seen))); } });
    const slow = store.check();
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    phone.world.phone = newer;
    const quick = store.check();
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    waiting[1]();
    await quick;
    waiting[0]();
    await slow;
    expect(store.getState().said?.state).toBe(state);
  });
});

describe("after a fix", () => {
  const seenThen = async (phone: ReturnType<typeof iphone>) => {
    const store = await opened(phone);
    store.seen();
    return store;
  };

  it("says it's connected for this visit, then nothing the next time", async () => {
    const phone = iphone({ phone: ran("key_rejected") });
    const store = await seenThen(phone);
    phone.world.phone = ran("waiting");
    store.fixed();
    expect(words(store)).toEqual({ text: "You’re connected again.", button: null });
    phone.world.now += MINUTE;
    await store.check();
    expect(words(store)?.text).toBe("You’re connected again.");
    await store.arrive();
    expect(store.getState().said).toBeNull();
    expect((await opened(phone)).getState().said).toBeNull();
  });

  it("isn't undone by a check that began before it", async () => {
    const phone = iphone({ phone: ran("key_rejected") });
    const store = await seenThen(phone);
    const slow = store.check();
    store.fixed();
    await slow;
    expect(store.getState().said?.state).toBe("fixed");
  });

  it("says it's reading the texts once AI may, however the yes came, and only tells the phone once", async () => {
    const phone = iphone({ phone: ran("needs_ai", TEXT_AT, 2) });
    const allowTexts = vi.fn(async () => void (phone.world.phone = ran("sent")));
    const store = phone.open(AMA, { allowTexts });
    await store.check();
    store.seen();
    expect(await Promise.all([store.letRead(), store.letRead()])).toEqual([true, true]);
    expect(allowTexts).toHaveBeenCalledTimes(1);
    expect(words(store)).toEqual({ text: "Thanks. I’m reading them now.", button: null });
  });

  it("keeps the button when the phone still holds the texts", async () => {
    const store = iphone({ phone: ran("needs_ai", TEXT_AT, 2) }).open(AMA, { allowTexts: async () => undefined });
    await store.check();
    expect(await store.letRead()).toBe(false);
    expect(words(store)?.button).toBe("Let AI read them");
  });

  it("doesn't call it fixed when setting it up again was left halfway", async () => {
    const phone = iphone({ logging: on("old_key"), phone: neverRan });
    const store = await seenThen(phone);
    phone.world.logging = notLinked;
    await store.check();
    expect(store.getState().said?.state).toBe("open");
  });

  it("goes quietly when it's fixed before they saw it, or logging is turned off", async () => {
    const healed = iphone({ phone: ran("empty") });
    const unseen = await opened(healed);
    healed.world.phone = ran("sent");
    await unseen.check();
    expect(unseen.getState().said).toBeNull();

    const off = iphone({ phone: ran("empty") });
    const store = await seenThen(off);
    off.world.logging = { status: "not_set_up" };
    await store.check();
    expect(store.getState().said).toBeNull();
  });
});

describe("a shortcut they changed", () => {
  const changed = async () => {
    const phone = iphone({ phone: ran("empty") });
    const store = await opened(phone);
    store.seen();
    store.tried(store.getState().said!.failure);
    return { phone, store };
  };

  it("isn't brought up again, in this visit or after a restart", async () => {
    const { phone, store } = await changed();
    expect(words(store)).toEqual({ text: "Thanks. I’ll watch for your next payment text.", button: null });
    await store.check();
    expect(store.getState().said?.state).toBe("tried");
    const next = await opened(phone);
    expect(next.getState()).toEqual({ said: null, unseen: false });
  });

  it("is when a newer text comes empty", async () => {
    const { phone } = await changed();
    phone.world.phone = ran("empty", TEXT_AT + 5 * MINUTE);
    const store = await opened(phone);
    expect(store.getState()).toMatchObject({ said: { failure: { fix: "shortcuts", at: TEXT_AT + 5 * MINUTE, texts: 0 }, state: "open" }, unseen: true });
  });

  it("is when they try it again straight away and that comes empty too", async () => {
    const { phone, store } = await changed();
    phone.world.phone = ran("empty", TEXT_AT + 20_000);
    await store.check();
    expect(store.getState()).toMatchObject({ said: { state: "open" }, unseen: true });
  });

  it("isn't mistaken for a newer one when the server's clock is a little behind the phone", async () => {
    const { phone } = await changed();
    phone.world.phone = linked;
    phone.world.logging = on("no_text");
    phone.world.failedAt.empty = new Date(TEXT_AT + 8000).toISOString();
    expect((await opened(phone)).getState().said).toBeNull();
  });

  it("is still broken when a text failed while they were changing it", async () => {
    const phone = iphone({ phone: ran("empty") });
    const store = await opened(phone);
    const { failure } = store.getState().said!;
    phone.world.phone = ran("empty", TEXT_AT + 5 * MINUTE);
    await store.check();
    store.tried(failure);
    expect(store.getState().said).toMatchObject({ state: "open", failure: { at: TEXT_AT + 5 * MINUTE } });
  });

  it("is said to work once a text comes through", async () => {
    const { phone, store } = await changed();
    phone.world.phone = ran("sent", TEXT_AT + 5 * MINUTE);
    await store.check();
    expect(words(store)?.text).toBe("Your payment texts are reaching me again.");
  });

  it("isn't forgotten when Settings opens the walkthrough while chat says something else was fixed", async () => {
    const { phone } = await changed();
    const store = await opened(phone);
    store.tried({ fix: "reconnect", at: TEXT_AT, clock: "phone", texts: 0 });
    expect((await opened(phone)).getState().said).toBeNull();
  });
});

describe("the badge", () => {
  it("goes up by one until the failure is seen in chat, and stays down after a restart", async () => {
    const phone = iphone({ phone: ran("empty") });
    const store = await opened(phone);
    expect([badgeCount(0, store.getState()), badgeCount(4, store.getState())]).toEqual([1, 5]);
    store.seen();
    expect(badgeCount(4, store.getState())).toBe(4);
    const next = await opened(phone);
    expect(words(next)?.button).toBe("Fix it");
    expect(badgeCount(0, next.getState())).toBe(0);
  });

  it("goes up again for a newer failure, and for more texts waiting", async () => {
    const phone = iphone({ phone: ran("needs_ai", TEXT_AT, 1) });
    const store = await opened(phone);
    store.seen();
    phone.world.phone = ran("needs_ai", TEXT_AT + 10_000, 2);
    await store.check();
    expect(words(store)?.text).toBe("2 payment texts are waiting. I need AI to read them.");
    expect(badgeCount(0, store.getState())).toBe(1);
  });

  it("tells the tab only when something changed", async () => {
    const store = iphone({ phone: ran("empty") }).open();
    const listener = vi.fn();
    store.subscribe(listener);
    await store.check();
    await store.check();
    store.seen();
    store.seen();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("after someone else signs in", () => {
  it("ignores an answer about the last person", async () => {
    const phone = iphone({ phone: ran("empty") });
    expect((await opened(phone, KOFI)).getState().said).toBeNull();
  });

  it("clears the last person's key before asking the phone", async () => {
    const phone = iphone({ phone: ran("empty") });
    phone.world.signedInAs = KOFI;
    const store = phone.open(KOFI, { leaveLastPerson: async () => void (phone.world.phone = { ...linked, hasRun: false }) });
    await store.check();
    expect(store.getState().said).toBeNull();
  });

  it("remembers each person's failures apart", async () => {
    const phone = iphone({ phone: ran("empty") });
    const ama = await opened(phone);
    ama.tried(ama.getState().said!.failure);
    phone.world.signedInAs = KOFI;
    expect((await opened(phone, KOFI)).getState().unseen).toBe(true);
    phone.world.signedInAs = AMA;
    expect((await opened(phone)).getState().said).toBeNull();
  });

  it("starts over when what was kept can't be read", async () => {
    const phone = iphone({ phone: ran("empty") });
    phone.kept.set(AMA, "{");
    expect((await opened(phone)).getState().unseen).toBe(true);
  });
});

describe("its place in the thread", () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
  const message = (id: string, when: number, over: Partial<ChatMessage> = {}): ChatMessage => ({ id, role: "assistant", text: "Hi", channel: "web", createdAt: new Date(when).toISOString(), clientId: null, ...over });
  const waiting = (id: string, when: number) =>
    message(id, when, {
      clientId: `bank_notice_${id}`,
      paymentNotice: { bankMessageId: id, requiresPurpose: true },
      notice: { source: "momo", direction: "out", amount: "96.00", currency: "GHS", party: "Chop Bar", at: "2026-12-26T13:14:00" },
      receipts: [{ transactionId: id, item: "Out of MoMo", amount: "96.00", currency: "GHS", category: "Money out", date: "2026-12-26" }],
    });
  const thread = (messages: ChatMessage[]): ThreadState => ({ messages, choices: [], busy: false, revealing: null, lines: {}, filing: {}, trouble: {}, now: NOW });
  const said = (when: number): Said => ({ failure: { fix: "shortcuts", at: TEXT_AT, clock: "phone", texts: 0 }, at: when, state: "open" });
  const isSaid = (row: ThreadRow): row is SaidRow => "said" in row;
  const shown = (messages: ChatMessage[], when: number, now = NOW) => threadRows(rowsOf(thread(messages)), said(when), now).map((row) => `${isSaid(row) ? "trouble" : row.message.id}${row.day ? ` (${row.day})` : ""}`);

  it("is where the text failed, or at the end when nothing came after", () => {
    const messages = [message("a", at(26, 9)), message("b", at(26, 12))];
    expect(shown(messages, at(26, 10))).toEqual(["a (Today)", "trouble", "b"]);
    expect(shown(messages, at(26, 12))).toEqual(["a (Today)", "b", "trouble"]);
    expect(shown(messages, at(26, 8))).toEqual(["trouble (Today)", "a", "b"]);
    expect(shown([], at(26, 8))).toEqual(["trouble (Today)"]);
  });

  it("carries the day when it's the first that day, and never says one twice", () => {
    const messages = [message("a", at(24, 9)), message("b", at(26, 12))];
    expect(shown(messages, at(24, 10))).toEqual(["a (Thu 24 Dec)", "trouble", "b (Today)"]);
    expect(shown(messages, at(25, 10))).toEqual(["a (Thu 24 Dec)", "trouble (Yesterday)", "b (Today)"]);
    expect(shown(messages, at(26, 10))).toEqual(["a (Thu 24 Dec)", "trouble (Today)", "b"]);
  });

  it("says Today just after midnight, before the thread has noticed the new day", () => {
    expect(shown([message("a", at(26, 12))], at(27, 0, 1), at(26, 23, 59))).toEqual(["a (Yesterday)", "trouble (Today)"]);
  });

  it("changes nothing about the messages: the live card, the deck and the newest stay as they were", () => {
    const card = message("card", at(26, 13), { text: "Save this?\nSpent: GH₵60.00 · Food · Dinner · 3 Dec 2026" });
    for (const messages of [[waiting("p1", at(26, 12)), waiting("p2", at(26, 12, 20)), waiting("p3", at(26, 12, 40))], [message("a", at(26, 9)), card]]) {
      const before = rowsOf(thread(messages));
      for (const when of [at(26, 8), at(26, 12, 30), at(26, 14)]) {
        const after = threadRows(before, said(when), NOW).filter((row) => !isSaid(row));
        expect(after.map((row) => ({ ...row, day: null }))).toEqual(before.map((row) => ({ ...row, day: null })));
      }
    }
    const deck = [waiting("p1", at(26, 12)), waiting("p2", at(26, 12, 20)), waiting("p3", at(26, 12, 40))];
    expect(shown(deck, at(26, 12, 30))).toEqual(["trouble (Today)", "p3"]);
    expect(shown(deck, at(26, 12, 41))).toEqual(["p3 (Today)", "trouble"]);
  });

  it("follows the deck's newest payment even when an older one is in front", () => {
    const deck = { ...thread([waiting("p1", at(26, 12)), waiting("p2", at(26, 12, 40))]), trouble: { p1: { text: "Try again." } } } as ThreadState;
    const rows = threadRows(rowsOf(deck), said(at(26, 12, 30)), NOW);
    expect(rows.map((row) => (isSaid(row) ? "trouble" : row.message.id))).toEqual(["trouble", "p1"]);
  });
});
