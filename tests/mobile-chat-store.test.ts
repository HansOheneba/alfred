import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { undoBudgetSave, undoPaymentSave } from "@/app/chat/chat-panel";

import { createChat, type ChatIO, type History, type Turn, type TurnBody } from "../apps/mobile/src/lib/chat-store";
import { rowsOf } from "../apps/mobile/src/lib/message-view";
import type { ChatMessage, SaveReceipt, ServerMessage } from "../apps/mobile/src/lib/thread";
import { undoSave } from "../apps/mobile/src/lib/undo";

const message = (over: Partial<ServerMessage>): ServerMessage => ({ id: "m1", role: "assistant", text: "Hi", channel: "web", createdAt: "2026-12-10T10:00:00.000Z", clientId: null, ...over });
const at = (minute: number) => `2026-12-11T10:${String(minute).padStart(2, "0")}:00.000Z`;
const receipt: SaveReceipt = { transactionId: "t1", item: "Okada", amount: "7.00", currency: "GHS", category: "Transport", date: "2026-12-11" };

function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function setup(copy: ChatMessage[] = []) {
  const reads: ReturnType<typeof pending<History>>[] = [];
  const turns: (ReturnType<typeof pending<Turn>> & { body: TurnBody; onStep: (step: string) => void })[] = [];
  const io = {
    allowed: vi.fn<ChatIO["allowed"]>(() => true),
    history: vi.fn(() => { const read = pending<History>(); reads.push(read); return read.promise; }),
    turn: vi.fn((body: TurnBody, onStep: (step: string) => void) => { const turn = { ...pending<Turn>(), body, onStep }; turns.push(turn); return turn.promise; }),
    send: vi.fn<ChatIO["send"]>(async () => ({ ok: true, status: 200 })),
    keep: vi.fn(),
    ledgerChanged: vi.fn(),
    feel: vi.fn(),
    revealsWords: vi.fn(() => false),
    announce: vi.fn(),
  } satisfies ChatIO;
  const chat = createChat(io, copy);
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const landed = async (read: number, messages: ServerMessage[], choices: Extract<History, { ok: true }>["choices"] = "none") => { reads[read].resolve({ ok: true, messages, choices }); await settle(); };
  const answered = async (turn: number, over: Partial<Extract<Turn, { ok: true }>>) => { turns[turn].resolve({ ok: true, messages: [], choices: [], ledgerChanged: false, ...over }); await settle(); };
  const failed = async (turn: number) => { turns[turn].resolve({ ok: false, text: "Alfred could not reach the server." }); await settle(); };
  const texts = () => chat.getState().messages.map((item) => item.text);
  return { chat, io, reads, turns, landed, answered, failed, texts, settle };
}

async function open(messages: ServerMessage[] = [message({})]) {
  const it = setup();
  void it.chat.refresh();
  await it.landed(0, messages);
  return it;
}

beforeEach(() => { vi.useFakeTimers({ now: new Date(at(30)) }); });
afterEach(() => { vi.useRealTimers(); });

describe("opening the conversation", () => {
  it("shows the kept copy at once but sends nothing until the first read lands", async () => {
    const { chat, io, landed, texts } = setup([message({ text: "From last time" })]);
    expect(chat.getState()).toMatchObject({ fresh: false, messages: [{ text: "From last time" }] });
    void chat.refresh();
    void chat.say("lunch 50");
    void chat.decide("confirm", "a1");
    expect(io.turn).not.toHaveBeenCalled();
    expect(io.keep).not.toHaveBeenCalled();
    await landed(0, [message({ id: "m9", text: "The truth" })]);
    expect(texts()).toEqual(["The truth"]);
    expect(chat.getState().fresh).toBe(true);
    expect(io.keep).toHaveBeenLastCalledWith([expect.objectContaining({ id: "m9" })]);
  });

  it("keeps the copy on screen and says so when the first read fails", async () => {
    const { chat, reads, texts, settle } = setup([message({ text: "From last time" })]);
    void chat.refresh();
    reads[0].resolve({ ok: false, text: "Your conversation couldn't load." });
    await settle();
    expect(texts()).toEqual(["From last time"]);
    expect(chat.getState()).toMatchObject({ fresh: false, readError: "Your conversation couldn't load." });
  });
});

describe("someone who hasn't let AI have their data", () => {
  async function asked() {
    const it = await open([message({ id: "q", text: "Save it?", actionId: "a1" })]);
    const question = pending<boolean>();
    it.io.allowed.mockReturnValue(question.promise);
    const answer = async (yes: boolean) => { question.resolve(yes); await it.settle(); };
    return { ...it, answer };
  }
  type Asked = Awaited<ReturnType<typeof asked>>;
  const ways: [string, (chat: Asked["chat"]) => Promise<void>][] = [
    ["a message", (chat) => chat.say("lunch 45")],
    ["a photo", (chat) => chat.sendPhoto("file:///receipt.jpg")],
    ["Save", (chat) => chat.decide("confirm", "a1")],
    ["an answer button", (chat) => chat.choose("d:1", "Food")],
    ["Retry", (chat) => chat.retry({ ...message({ id: "u", role: "user", text: "okada 7", clientId: "c1" }), status: "failed" })],
  ];

  it.each(ways)("sends nothing for %s before a yes, and nothing changes after Not now", async (_what, send) => {
    const { chat, io, answer } = await asked();
    const before = chat.getState();
    let done = false;
    void send(chat).then(() => { done = true; });
    expect(chat.getState()).toBe(before);
    await answer(false);
    expect(done).toBe(true);
    expect(chat.getState()).toBe(before);
    expect(io.turn).not.toHaveBeenCalled();
    expect(io.feel).not.toHaveBeenCalled();
  });

  it.each(ways)("sends %s, once, after Agree", async (_what, send) => {
    const { chat, io, answer } = await asked();
    void send(chat);
    void send(chat);
    expect(io.turn).not.toHaveBeenCalled();
    await answer(true);
    expect(io.turn).toHaveBeenCalledOnce();
    expect(chat.getState().busy).toBe(true);
  });

  it("tells the box to let go of the words only once they're sent", async () => {
    const sent = vi.fn();
    const no = await asked();
    void no.chat.say("lunch 45", sent);
    await no.answer(false);
    expect(sent).not.toHaveBeenCalled();
    const yes = await asked();
    void yes.chat.say("lunch 45", sent);
    expect(sent).not.toHaveBeenCalled();
    await yes.answer(true);
    expect(sent).toHaveBeenCalledOnce();
    const agreed = await open();
    void agreed.chat.say("lunch 45", sent);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it("sends nothing if the conversation closed while they were deciding", async () => {
    const { chat, io, answer } = await asked();
    const stop = chat.start();
    void chat.say("lunch 45");
    stop();
    await answer(true);
    expect(io.turn).not.toHaveBeenCalled();
  });
});

describe("sending", () => {
  it("shows the message at once, the steps, then the reply in its place", async () => {
    const { chat, turns, answered, io } = await open();
    void chat.say("lunch 50");
    expect(chat.getState()).toMatchObject({ busy: true, messages: [{ id: "m1" }, { text: "lunch 50", status: "sending" }] });
    turns[0].onStep("Saving it");
    expect(chat.getState().step).toBe("Saving it");
    const { clientId } = turns[0].body;
    await answered(0, { ledgerChanged: true, messages: [message({ id: "u", role: "user", text: "lunch 50", clientId, createdAt: at(30) }), message({ id: "r", text: "Saved.", clientId, createdAt: at(31), receipts: [receipt] })] });
    expect(chat.getState()).toMatchObject({ busy: false, step: null, lines: { r: "counting" }, messages: [{ id: "m1" }, { id: "u", status: "sent" }, { id: "r" }] });
    expect(io.ledgerChanged).toHaveBeenCalledOnce();
    expect(io.feel.mock.calls).toEqual([["sent"], ["saved"]]);
  });

  it("marks a message that failed, keeps the buttons, and sends the same one again", async () => {
    const it = await open();
    const choices = [[{ label: "Food", choice: "d:1" }]];
    void it.chat.say("okada 7");
    await it.answered(0, { messages: [message({ id: "q", text: "Which one?", createdAt: at(30) })], choices });
    vi.setSystemTime(new Date(at(31)));
    void it.chat.choose("d:1", "Food");
    const { clientId } = it.turns[1].body;
    await it.failed(1);
    const own = it.chat.getState().messages.at(-1)!;
    expect(own).toMatchObject({ text: "Food", status: "failed", clientId });
    expect(it.chat.getState()).toMatchObject({ choices, error: "Alfred could not reach the server." });
    // The save may have gone through before the answer was lost.
    expect(it.io.ledgerChanged).toHaveBeenCalledOnce();
    void it.chat.retry(own);
    expect(it.turns[2].body).toEqual({ text: "Food", clientId });
    expect(it.chat.getState().messages.filter((item) => item.text === "Food")).toHaveLength(1);
    expect(it.chat.getState().error).toBe("");
  });

  it("sends a failed photo again as the photo, with the same client id", async () => {
    const { chat, turns, failed } = await open();
    void chat.sendPhoto("file:///photo.jpg");
    const first = turns[0].body;
    expect(chat.getState().messages.at(-1)).toMatchObject({ text: "📷 Screenshot", status: "sending" });
    await failed(0);
    void chat.retry(chat.getState().messages.at(-1)!);
    expect(first).toEqual({ photo: "file:///photo.jpg", clientId: expect.any(String) });
    expect(turns[1].body).toEqual(first);
  });

  it("settles a card by its button or by a typed yes, so it never reads Not saved", async () => {
    const { chat, turns, answered } = await open([message({ id: "c1", actionId: "a1" })]);
    void chat.decide("confirm", "a1");
    expect(turns[0].body).toEqual({ decision: "confirm", actionId: "a1", clientId: "confirm-a1" });
    await answered(0, { messages: [message({ id: "c2", actionId: "a2", createdAt: at(31) })] });
    expect(chat.getState().messages[0].settled).toBe(true);
    void chat.say("yes");
    await answered(1, { settledActionId: "a2" });
    expect(chat.getState().messages.find((item) => item.id === "c2")?.settled).toBe(true);
  });

  it("lets only one turn go at a time", async () => {
    const { chat, io } = await open();
    void chat.say("lunch 50");
    void chat.say("okada 7");
    expect(io.turn).toHaveBeenCalledOnce();
  });

  it("holds the words back only when motion is allowed, and never for a card", async () => {
    const { chat, io, answered } = await open();
    io.revealsWords.mockReturnValue(true);
    void chat.say("hi");
    await answered(0, { messages: [message({ id: "r1", createdAt: at(31) }), message({ id: "w1", createdAt: at(32), milestone: { kind: "goal", badge: null, title: "", sub: "", streak: 1 } })] });
    expect(chat.getState().revealing).toBe("r1");
    chat.revealed("r1");
    expect(chat.getState().revealing).toBeNull();
    void chat.say("how's my month");
    await answered(1, { messages: [message({ id: "r2", createdAt: at(33), chart: { kind: "month", currency: "GHS", title: "", span: "", inMinor: 0, outMinor: 0, rows: [] } })] });
    expect(chat.getState().revealing).toBeNull();
    void chat.say("lunch 60");
    await answered(2, { messages: [message({ id: "r3", createdAt: at(34), text: "Save this?\nSpent: GH₵60.00 · Food · 3 Dec 2026", actionId: "a9" })] });
    expect(chat.getState().revealing).toBeNull();
  });
});

describe("VoiceOver", () => {
  it("reads each new reply out once, whole, whichever way it arrives", async () => {
    const { chat, io, landed, answered } = await open();
    expect(io.announce).not.toHaveBeenCalled();
    io.revealsWords.mockReturnValue(true);
    void chat.say("hi");
    const reply = message({ id: "r1", text: "Hello there", createdAt: at(31) });
    await answered(0, { messages: [reply] });
    void chat.refresh();
    await landed(1, [message({}), reply]);
    void chat.refresh();
    await landed(2, [message({}), reply, message({ id: "r2", text: "How was lunch?", createdAt: at(32) })]);
    expect(io.announce.mock.calls).toEqual([["Hello there"], ["How was lunch?"]]);
  });
});

describe("keeping up to date", () => {
  it("never lets a read started before a turn cover it, and reads again after", async () => {
    const { chat, io, landed, answered, texts } = await open();
    void chat.refresh();
    void chat.say("lunch 50");
    await landed(1, [message({ text: "A stale copy" })]);
    expect(texts()).toEqual(["Hi", "lunch 50"]);
    await answered(0, { messages: [message({ id: "r", text: "Saved.", createdAt: at(40) })] });
    expect(texts()).toEqual(["Hi", "lunch 50", "Saved."]);
    expect(io.history).toHaveBeenCalledTimes(3);
  });

  it("lets only the newest of two reads land", async () => {
    const { chat, landed, texts } = await open();
    chat.inserted("new-1");
    await vi.advanceTimersByTimeAsync(400);
    chat.inserted("new-2");
    await vi.advanceTimersByTimeAsync(400);
    await landed(2, [message({}), message({ id: "new-1", text: "One", createdAt: at(1) }), message({ id: "new-2", text: "Two", createdAt: at(2) })]);
    await landed(1, [message({ text: "An older read" })]);
    expect(texts()).toEqual(["Hi", "One", "Two"]);
  });

  it("reads once for a burst of new rows, and not at all for one it already shows", async () => {
    const { chat, io } = await open();
    chat.inserted("m1");
    await vi.advanceTimersByTimeAsync(1000);
    expect(io.history).toHaveBeenCalledTimes(1);
    chat.inserted("a");
    chat.inserted("b");
    await vi.advanceTimersByTimeAsync(1000);
    expect(io.history).toHaveBeenCalledTimes(2);
  });

  it("waits for the turn being sent before reading a new row, and skips it if the turn brought it", async () => {
    const { chat, io, answered } = await open();
    void chat.say("lunch 50");
    chat.inserted("r");
    await vi.advanceTimersByTimeAsync(1000);
    expect(io.history).toHaveBeenCalledTimes(1);
    await answered(0, { messages: [message({ id: "r", createdAt: at(31) })] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(io.history).toHaveBeenCalledTimes(1);

    void chat.say("okada 7");
    chat.inserted("from-telegram");
    await answered(1, {});
    expect(io.history).toHaveBeenCalledTimes(2);
  });

  it("joins a read already running, and skips one when the last is recent", async () => {
    const { chat, io, landed } = await open();
    void chat.refreshIfOlderThan(30_000);
    expect(io.history).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(31_000);
    void chat.refreshIfOlderThan(30_000);
    void chat.refresh();
    expect(io.history).toHaveBeenCalledTimes(2);
    await landed(1, [message({})]);
  });

  it("marks the other tabs stale when the new message says the books changed", async () => {
    const { chat, io, landed } = await open();
    expect(io.ledgerChanged).not.toHaveBeenCalled();
    void chat.refresh();
    await landed(1, [message({}), message({ id: "t", ledgerChanged: false, createdAt: at(1) })]);
    expect(io.ledgerChanged).not.toHaveBeenCalled();
    void chat.refresh();
    await landed(2, [message({}), message({ id: "t2", ledgerChanged: true, createdAt: at(2) })]);
    expect(io.ledgerChanged).toHaveBeenCalledOnce();
  });

  it("clears the error when the reply turns out to have arrived while the app was away", async () => {
    const { chat, turns, landed, failed } = await open();
    void chat.say("lunch 50");
    void chat.refresh();
    const { clientId } = turns[0].body;
    await failed(0);
    expect(chat.getState().error).not.toBe("");
    await landed(1, [message({}), message({ id: "u", role: "user", text: "lunch 50", clientId, createdAt: at(30) })]);
    expect(chat.getState().error).not.toBe("");
    void chat.refresh();
    await landed(2, [message({}), message({ id: "u", role: "user", text: "lunch 50", clientId, createdAt: at(30) }), message({ id: "r", clientId, createdAt: at(31) })]);
    expect(chat.getState()).toMatchObject({ error: "", messages: [{}, { id: "u", status: "sent" }, { id: "r" }] });
  });

  it("takes the buttons off a card that was answered somewhere else", async () => {
    const { chat, landed } = await open([message({ id: "c1", actionId: "a1" })]);
    void chat.refresh();
    await landed(1, [message({ id: "c1" })]);
    expect(chat.getState().messages[0].actionId).toBeNull();
  });

  it("keeps a turn's own buttons through a read, until the question changes", async () => {
    const { chat, landed, answered } = await open();
    const card = message({ id: "c1", actionId: "a1", createdAt: at(31) });
    const choices = [[{ label: "Another category", choice: "m:a1:other" }]];
    void chat.say("bolt 20");
    await answered(0, { messages: [card], choices });
    void chat.refresh();
    await landed(1, [message({}), card]);
    expect(chat.getState().choices).toEqual(choices);
    void chat.refresh();
    await landed(2, [message({}), { ...card, actionId: undefined, cardExpired: true }]);
    expect(chat.getState().choices).toEqual([]);
  });

  it("says when the answer buttons couldn't be read", async () => {
    const { chat, landed } = setup();
    void chat.refresh();
    await landed(0, [message({ text: "What was this for?" })], "failed");
    expect(chat.getState()).toMatchObject({ choices: [], choicesFailed: true });
  });

  it("does nothing more once it's stopped", async () => {
    const { chat, io, landed } = await open();
    io.keep.mockClear();
    void chat.refresh();
    chat.start()();
    await landed(1, [message({ id: "late" })]);
    chat.inserted("later");
    await vi.advanceTimersByTimeAsync(1000);
    expect(io.keep).not.toHaveBeenCalled();
    expect(io.history).toHaveBeenCalledTimes(2);
  });
});

describe("taking a save back", () => {
  const request = () => {
    const calls: unknown[] = [];
    const status = { current: 200 };
    const web = vi.fn(async (path: string, init: RequestInit) => { calls.push([path, init.method, JSON.parse(String(init.body))]); return { ok: status.current === 200, status: status.current } as Response; });
    const app: ChatIO["send"] = async (path, method, body) => { calls.push([path, method, body]); return { ok: status.current === 200, status: status.current }; };
    return { calls, status, web: web as unknown as typeof fetch, app };
  };

  it.each([
    { name: "payments", receipts: [receipt, { ...receipt, transactionId: "t2" }] },
    { name: "a new budget", receipts: [{ ...receipt, budget: { period: "2026-12", previous: null } }] },
    { name: "a changed budget", receipts: [{ ...receipt, budget: { period: "2026-12", previous: "250.00" } }] },
  ])("asks for $name the way the web does", async ({ receipts }) => {
    for (const status of [200, 404, 500]) {
      const [web, app] = [request(), request()];
      web.status.current = app.status.current = status;
      const expected = "budget" in receipts[0] ? await undoBudgetSave(receipts[0], web.web) : await undoPaymentSave(receipts, web.web);
      expect(await undoSave(receipts, app.app)).toBe(expected);
      expect(app.calls).toEqual(web.calls);
    }
  });

  async function withSave() {
    const it = await open();
    void it.chat.say("okada 7");
    await it.answered(0, { messages: [message({ id: "r", receipts: [receipt], createdAt: at(31) })] });
    return it;
  }

  it("settles to Saved when the bar runs out, and can't be undone after", async () => {
    const { chat, io } = await withSave();
    chat.settleLine("r");
    expect(chat.getState().lines.r).toBe("saved");
    await chat.undo("r");
    expect(io.send).not.toHaveBeenCalled();
  });

  it("undoes once, and the bar running out meanwhile changes nothing", async () => {
    const { chat, io } = await withSave();
    const first = chat.undo("r");
    expect(chat.getState().lines.r).toBe("undoing");
    void chat.undo("r");
    chat.settleLine("r");
    await first;
    expect(chat.getState().lines.r).toBe("undone");
    expect(io.send).toHaveBeenCalledOnce();
    expect(io.ledgerChanged).toHaveBeenCalledOnce();
  });

  it("offers Undo again and says so when it didn't go through", async () => {
    const { chat, io } = await withSave();
    io.send.mockRejectedValue(new Error("offline"));
    await chat.undo("r");
    expect(chat.getState()).toMatchObject({ lines: { r: "counting" }, error: "That couldn’t be undone. Try again." });
  });
});

describe("answers that don't need the model", () => {
  it("sets an offered budget for this month, or puts the offer away", async () => {
    const offer = message({ budgetOffer: { category: "Food", minor: 30050, currency: "GHS", open: true } });
    const { chat, io } = await open([offer, { ...offer, id: "m2", createdAt: at(1) }]);
    expect(await chat.answerOffer("m1", true, "2026-12")).toBe(true);
    expect(await chat.answerOffer("m2", false, "2026-12")).toBe(true);
    expect(io.send.mock.calls).toEqual([["/api/budgets", "POST", { category: "Food", amount: "300.50", period: "2026-12" }], ["/api/budgets/tracked", "PATCH", { category: "Food" }]]);
    expect(chat.getState().messages).toMatchObject([{ budgetSet: true, budgetOffer: { open: false } }, { budgetSet: false, budgetOffer: { open: false } }]);
    io.send.mockResolvedValue({ ok: false, status: 500 });
    expect(await chat.answerOffer("m1", true, "2026-12")).toBe(false);
  });

  it("reads Alfred's answer after Got it and a check-in, and only if they were saved", async () => {
    const { chat, io, landed } = await open();
    const first = chat.gotIt("m1");
    await vi.advanceTimersByTimeAsync(0);
    await landed(1, [message({})]);
    expect(await first).toBe(true);
    io.send.mockResolvedValue({ ok: false, status: 403 });
    expect(await chat.answerCheckin("skip")).toBe(false);
    expect(io.send.mock.calls).toEqual([["/api/chat/announcement", "POST", { messageId: "m1" }], ["/api/checkins", "POST", { answer: "skip" }]]);
    expect(io.history).toHaveBeenCalledTimes(2);
    expect(io.turn).not.toHaveBeenCalled();
  });
});

describe("saying what a payment was for", () => {
  const card = (category: string, over: Partial<ServerMessage> = {}) => message({
    id: "p", clientId: "bank_notice_p", text: "Logged GH₵96.00 to Chop Bar.", paymentNotice: { bankMessageId: "b1", requiresPurpose: category === "Money out" },
    notice: { source: "momo", direction: "out", amount: "96.00", currency: "GHS", party: "Chop Bar", at: at(1) }, receipts: [{ ...receipt, category }], ...over,
  });
  const shown = (chat: Awaited<ReturnType<typeof open>>["chat"]) => {
    const row = rowsOf(chat.getState())[0].view;
    return row.kind === "payment" ? { category: row.card.category, asks: row.card.asks, status: row.card.status, trouble: row.trouble } : null;
  };
  const filed = (category: string) => ({ category, asks: false, status: "logged", trouble: null });
  const asking = { category: null, asks: true, status: "logged", trouble: null };

  it("shows the answer at once, sends it once however often it's tapped, and keeps what the server says", async () => {
    const it = await open([card("Money out")]);
    const answer = pending<{ ok: boolean; status: number }>();
    it.io.send.mockReturnValueOnce(answer.promise);
    void it.chat.file("p", "Food");
    void it.chat.file("p", "Food");
    void it.chat.file("p", "Transport");
    expect(shown(it.chat)).toEqual(filed("Food"));
    expect(it.io.send.mock.calls).toEqual([["/api/bank/reason", "POST", { bankMessageId: "b1", choice: "Food" }]]);
    expect(it.io.feel.mock.calls).toEqual([["picked"]]);
    answer.resolve({ ok: true, status: 200 });
    await it.settle();
    expect(shown(it.chat)).toEqual(filed("Food"));
    expect(it.io.ledgerChanged).toHaveBeenCalledOnce();
    await it.landed(1, [card("Food")]);
    expect(shown(it.chat)).toEqual(filed("Food"));
    expect(it.chat.getState().filing).toEqual({});
  });

  it("asks again, and says so, when the answer never got there", async () => {
    const it = await open([card("Money out")]);
    it.io.send.mockRejectedValueOnce(new Error("offline"));
    void it.chat.file("p", "Food");
    await it.settle();
    await it.landed(1, [card("Money out")]);
    expect(shown(it.chat)).toEqual({ ...asking, trouble: "That didn’t save. Try again." });
    expect(it.io.feel).toHaveBeenLastCalledWith("failed");
    void it.chat.file("p", "Food");
    expect(shown(it.chat)).toEqual(filed("Food"));
  });

  it("asks again when the network is gone altogether, and rights itself when a later read has the answer", async () => {
    const it = await open([card("Money out")]);
    it.io.send.mockRejectedValueOnce(new Error("offline"));
    void it.chat.file("p", "Food");
    await it.settle();
    it.reads[1].resolve({ ok: false, text: "Alfred could not reach the server." });
    await it.settle();
    expect(shown(it.chat)).toMatchObject({ asks: true, trouble: "That didn’t save. Try again." });
    void it.chat.refresh();
    await it.landed(2, [card("Food")]);
    expect(shown(it.chat)).toEqual(filed("Food"));
  });

  it("counts as answered when it was saved and only the reply was lost", async () => {
    const it = await open([card("Money out")]);
    it.io.send.mockRejectedValueOnce(new Error("offline"));
    void it.chat.file("p", "Food");
    await it.settle();
    await it.landed(1, [card("Food")]);
    expect(shown(it.chat)).toEqual(filed("Food"));
    expect(it.io.ledgerChanged).toHaveBeenCalledOnce();
    expect(it.io.feel).not.toHaveBeenCalledWith("failed");
  });

  it("agrees with an answer given on another device", async () => {
    const it = await open([card("Money out")]);
    it.io.send.mockResolvedValueOnce({ ok: false, status: 409, text: "It's already Food." });
    void it.chat.file("p", "Food");
    await it.settle();
    await it.landed(1, [card("Food")]);
    expect(shown(it.chat)).toEqual(filed("Food"));
  });

  it("shows a payment removed elsewhere as removed, with no error", async () => {
    const it = await open([card("Money out")]);
    it.io.send.mockResolvedValueOnce({ ok: false, status: 409, text: "Only a payment logged from a text can be changed here." });
    void it.chat.file("p", "Food");
    await it.settle();
    await it.landed(1, [card("Money out", { receiptsGone: true })]);
    expect(shown(it.chat)).toMatchObject({ status: "removed", asks: false, trouble: null });
  });

  it("keeps a second change when the read for the first one lands late", async () => {
    const it = await open([card("Food")]);
    void it.chat.file("p", "Transport");
    await it.settle();
    const second = pending<{ ok: boolean; status: number }>();
    it.io.send.mockReturnValueOnce(second.promise);
    void it.chat.file("p", "People");
    await it.landed(1, [card("Transport")]);
    expect(shown(it.chat)).toEqual(filed("People"));
    second.resolve({ ok: true, status: 200 });
    await it.settle();
    await it.landed(2, [card("People")]);
    expect(shown(it.chat)).toEqual(filed("People"));
  });

  it("waits for a message being sent before it checks with the server", async () => {
    const it = await open([card("Money out")]);
    void it.chat.say("hello");
    void it.chat.file("p", "Food");
    await it.settle();
    expect(it.io.history).toHaveBeenCalledOnce();
    expect(shown(it.chat)).toEqual(filed("Food"));
    await it.answered(0, {});
    await it.landed(1, [card("Food")]);
    expect(shown(it.chat)).toEqual(filed("Food"));
  });

  it("turns Always on and off, and flips back when that didn't save", async () => {
    const always = (on: boolean) => ({ payee: "Chop Bar", on });
    const it = await open([card("Food", { always: always(false) })]);
    const now = () => it.chat.getState().messages[0].always?.on;
    void it.chat.setAlways("p", true);
    expect(now()).toBe(true);
    expect(it.io.send).toHaveBeenLastCalledWith("/api/bank/reason/always", "POST", { bankMessageId: "b1", on: true });
    await it.settle();
    await it.landed(1, [card("Food", { always: always(true) })]);
    it.io.send.mockRejectedValueOnce(new Error("offline"));
    void it.chat.setAlways("p", false);
    await it.settle();
    expect(now()).toBe(true);
    await it.landed(2, [card("Food", { always: always(true) })]);
    expect(shown(it.chat)).toMatchObject({ trouble: "That didn’t save. Try again." });
  });

  it("believes the server when Always was saved and only the reply was lost", async () => {
    const it = await open([card("Food", { always: { payee: "Chop Bar", on: false } })]);
    it.io.send.mockRejectedValueOnce(new Error("offline"));
    void it.chat.setAlways("p", true);
    await it.settle();
    await it.landed(1, [card("Food", { always: { payee: "Chop Bar", on: true } })]);
    expect(it.chat.getState().messages[0].always?.on).toBe(true);
    expect(shown(it.chat)).toMatchObject({ trouble: null });
  });

  it("puts a removed payment back", async () => {
    const it = await open([card("Food", { receiptsGone: true, canPutBack: true })]);
    void it.chat.putBack("p");
    await it.settle();
    expect(it.io.send).toHaveBeenLastCalledWith("/api/bank/reason/restore", "POST", { bankMessageId: "b1" });
    expect(shown(it.chat)).toEqual(filed("Food"));
    await it.landed(1, [card("Food")]);
    expect(shown(it.chat)).toEqual(filed("Food"));
  });

  it("removes a payment, and says so when it couldn't", async () => {
    const it = await open([card("Food")]);
    it.io.send.mockResolvedValueOnce({ ok: false, status: 500 });
    await expect(it.chat.remove("p")).resolves.toBe(false);
    expect(shown(it.chat)).toEqual(filed("Food"));
    await expect(it.chat.remove("p")).resolves.toBe(true);
    expect(it.io.send).toHaveBeenLastCalledWith("/api/transactions", "DELETE", { transactionId: "t1" });
    expect(shown(it.chat)).toMatchObject({ status: "removed" });
  });
});
