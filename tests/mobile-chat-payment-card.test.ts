import { describe, expect, it } from "vitest";

import { reasonChoices as webReasonChoices } from "@/lib/bank/reason-choices";

import { categoryLook, TRANSFER_LOOK, UNKNOWN_LOOK } from "../apps/mobile/src/lib/category-look";
import { promptFor } from "../apps/mobile/src/lib/follow-ups";
import { rowKey, rowsOf, viewOf, type ThreadState } from "../apps/mobile/src/lib/message-view";
import { BETWEEN_ACCOUNTS, cardChoices, cardLook, choiceLook, currentChoice, listed, paymentCard, reasonChoices, stackWords } from "../apps/mobile/src/lib/payment-card";
import { mergeThread, type ChatMessage, type PaymentNotice, type SaveReceipt } from "../apps/mobile/src/lib/thread";

const AT = "2026-12-11T13:14:00";
const NOW = new Date(2026, 11, 11, 18, 0).getTime();
const receipt = (over: Partial<SaveReceipt> = {}): SaveReceipt => ({ transactionId: "t1", item: "Out of MoMo", amount: "96.00", currency: "GHS", category: "Food", date: "2026-12-11", ...over });
const notice = (over: Partial<PaymentNotice> = {}): PaymentNotice => ({ source: "momo", direction: "out", amount: "96.00", currency: "GHS", party: "Chop Bar", at: AT, ...over });
const payment = (over: Partial<ChatMessage> = {}, requiresPurpose = false): ChatMessage => ({
  id: "p1", role: "assistant", text: "Logged GH₵96.00 to Chop Bar.", channel: "web", createdAt: new Date(2026, 11, 11, 13, 14).toISOString(), clientId: "bank_notice_p1",
  paymentNotice: { bankMessageId: "b1", requiresPurpose }, notice: notice(), receipts: [receipt()], ...over,
});
const waiting = (id: string, minute: number, over: Partial<ChatMessage> = {}) =>
  payment({ id, clientId: `bank_notice_${id}`, createdAt: new Date(2026, 11, 11, 13, minute).toISOString(), receipts: [receipt({ transactionId: id, category: "Money out" })], ...over }, true);
const thread = (over: Partial<ThreadState>): ThreadState => ({ messages: [], choices: [], busy: false, revealing: null, lines: {}, filing: {}, trouble: {}, now: NOW, ...over });

describe("a payment's card", () => {
  it("offers what the server accepts, and only a few of them on the card", () => {
    for (const direction of ["in", "out"] as const) {
      expect(reasonChoices(direction)).toEqual(webReasonChoices(direction));
    }
    expect(cardChoices("out")).toEqual({ shown: ["Food", "Transport", "People", "Personal", "Utilities"], more: true });
    expect(cardChoices("in")).toEqual({ shown: ["Salary", "Gift", "Refund", BETWEEN_ACCOUNTS, "Other"], more: false });
  });

  it("wears the same icon as in Activity, whichever way the money went", () => {
    expect(cardLook({ kind: "in", category: "Salary" })).toEqual(categoryLook("Salary", "income"));
    expect(choiceLook("Salary", "in")).toEqual({ tone: "income", icon: "briefcase.fill" });
    expect(cardLook({ kind: "out", category: "Food" })).toEqual(categoryLook("Food"));
    expect(cardLook({ kind: "out", category: null })).toEqual(UNKNOWN_LOOK);
    expect([cardLook({ kind: "between", category: null }), choiceLook(BETWEEN_ACCOUNTS, "in")]).toEqual([TRANSFER_LOOK, TRANSFER_LOOK]);
  });

  it("is already logged while it still asks for a category", () => {
    const card = paymentCard(waiting("p1", 14));
    expect(card).toMatchObject({ status: "logged", asks: true, name: "Chop Bar", amount: "−GHS 96.00", detail: "MoMo · 1:14 PM", about: "Chop Bar · GHS 96.00 · 1:14 PM", category: null });
  });

  it("still asks when it was filed under a stand-in category overnight", () => {
    expect(paymentCard(payment({ receipts: [receipt({ category: "Money out" })] }))).toMatchObject({ status: "logged", asks: true, detail: "MoMo · 1:14 PM" });
  });

  it("doesn't say Logged for one today's server has only noticed", () => {
    expect(paymentCard(payment({ receipts: undefined }, true))).toMatchObject({ status: "pending", asks: true });
  });

  it("shows the category once it has one", () => {
    expect(paymentCard(payment())).toMatchObject({ status: "logged", asks: false, canChange: true, detail: "Food · MoMo · 1:14 PM" });
  });

  it("offers Always and Put it back only when the server can do them", () => {
    expect(paymentCard(payment())).toMatchObject({ always: null });
    expect(paymentCard(payment({ always: { payee: "Chop Bar", on: true } }))).toMatchObject({ always: { words: "Always Food for Chop Bar", on: true } });
    expect(paymentCard(payment({ receiptsGone: true }))).toMatchObject({ canPutBack: false });
    expect(paymentCard(payment({ receiptsGone: true, canPutBack: true }))).toMatchObject({ canPutBack: true });
  });

  it("asks at once about one still held in case it's a transfer", () => {
    expect(paymentCard(payment({ notice: notice({ pending: true }), receipts: [receipt({ category: "Money out" })] }))).toMatchObject({ status: "logged", asks: true });
  });

  it("changes as soon as an answer is tapped", () => {
    const card = paymentCard(waiting("p1", 14), "Transport");
    expect(card).toMatchObject({ status: "logged", asks: false, detail: "Transport · MoMo · 1:14 PM" });
    expect(currentChoice(paymentCard(waiting("p1", 14), BETWEEN_ACCOUNTS))).toBe(BETWEEN_ACCOUNTS);
  });

  it("shows money in, a transfer with its fee, a pending one and a removed one", () => {
    expect(paymentCard(payment({ notice: notice({ direction: "in", amount: "500.00", party: "Kofi Boateng" }), receipts: undefined }, true))).toMatchObject({ kind: "in", amount: "+GHS 500.00", name: "Kofi Boateng" });
    const moved = { amount: "200.00", currency: "GHS", from: { name: "MTN MoMo", source: "momo" }, to: { name: "Bank", source: "other" }, fee: "1.00" };
    expect(paymentCard(payment({ receipts: undefined, moved, notice: notice({ between: true }) }))).toMatchObject({ kind: "between", status: "logged", name: "MTN MoMo to Bank", amount: "GHS 200.00", detail: "Your accounts · 1:14 PM", fee: "−GHS 1.00", asks: false });
    expect(paymentCard(payment({ receipts: undefined, notice: notice({ pending: true }) }))).toMatchObject({ status: "pending", asks: false, canChange: true });
    expect(paymentCard(payment({ receiptsGone: true }, true))).toMatchObject({ status: "removed", asks: false, canChange: false, detail: "MoMo · 1:14 PM" });
  });
});

describe("payments in the thread", () => {
  const words: ChatMessage = { id: "w", role: "assistant", text: "Hi", channel: "web", createdAt: new Date(2026, 11, 10, 9).toISOString(), clientId: null };

  it("are cards, not bubbles, with no follow-up questions after them", () => {
    const messages = [words, payment()];
    expect(viewOf(messages[1], thread({ messages }))?.kind).toBe("payment");
    expect(promptFor({ ...thread({ messages }), fresh: true }, true)).toBeNull();
  });

  it("share a deck while several wait, the newest in front, and leave it one by one", () => {
    const messages = [words, waiting("a", 1), waiting("b", 2), waiting("c", 3), payment({ id: "done", clientId: "bank_notice_done", createdAt: new Date(2026, 11, 11, 13, 9).toISOString() })];
    const shown = (state: Partial<ThreadState>) => rowsOf(thread({ messages, ...state })).map(({ message, view }) => `${message.id}${view.kind === "payment" && view.waiting.length ? `:${view.waiting.length}` : ""}`);
    expect(shown({})).toEqual(["w", "c:3", "done"]);
    expect(shown({ filing: { c: { choice: "Food", saved: false } } })).toEqual(["w", "b:2", "c", "done"]);
    expect(shown({ filing: { b: { choice: "Food", saved: false } } })).toEqual(["w", "b", "c:2", "done"]);
    expect(shown({ filing: { a: { choice: "Food", saved: false }, b: { choice: "Food", saved: false } } })).toEqual(["w", "a", "b", "c", "done"]);
    expect(shown({ trouble: { a: { text: "Try again." } } } as Partial<ThreadState>)).toEqual(["w", "a:3", "done"]);
    expect(stackWords(3)).toBe("I logged three payments. What were they for?");
  });

  it("keep one place in the chat while the ones in front are answered", () => {
    const messages = [waiting("a", 1), waiting("b", 2), waiting("c", 3)];
    const keys = (state: Partial<ThreadState>) => rowsOf(thread({ messages, ...state })).map(rowKey);
    const before = keys({}), after = keys({ filing: { c: { choice: "Food", saved: false } } });
    expect(after[0]).toBe(before[0]);
    expect(new Set(after).size).toBe(2);
  });

  it("list a few at first, and never hide just one", () => {
    expect(listed(["a", "b", "c", "d", "e"], false)).toEqual({ shown: ["a", "b", "c", "d", "e"], more: 0 });
    expect(listed(["a", "b", "c", "d", "e", "f"], false)).toEqual({ shown: ["a", "b", "c", "d"], more: 2 });
    expect(listed(["a", "b", "c", "d", "e", "f"], true).more).toBe(0);
  });

  it("name their day in a deck shown under another one", () => {
    const [row] = rowsOf(thread({ messages: [waiting("a", 1, { createdAt: new Date(2026, 11, 10, 9).toISOString() }), waiting("b", 2)] }));
    expect(row.day).toBe("Today");
    expect(row.view.kind === "payment" && row.view.waiting.map(({ card, day }) => [card.id, day])).toEqual([["b", null], ["a", "Yesterday"]]);
  });

  it("say the day once, above its first message", () => {
    expect(rowsOf(thread({ messages: [words, waiting("a", 1), waiting("b", 2), payment({ createdAt: new Date(2026, 11, 11, 14).toISOString() })] })).map((row) => row.day)).toEqual(["Yesterday", "Today", null]);
  });

  it("can ask whether two texts are the same payment", () => {
    const choices = [[{ label: "Yes", choice: "d:1" }, { label: "No", choice: "d:2" }]];
    const asks = payment({ text: "Logged GH₵96.00 to Chop Bar. Is this the same payment as GH₵96.00 at 1:10 pm?" });
    expect(viewOf(asks, thread({ messages: [asks], choices }))).toMatchObject({ question: { text: "Is this the same payment as GH₵96.00 at 1:10 pm?", choices: choices[0] } });
  });

  it("drop what no longer holds when the server redraws one", () => {
    const moved = { amount: "96.00", currency: "GHS", from: { name: "MoMo", source: "momo" }, to: { name: "Bank", source: "other" } };
    const [asTransfer] = mergeThread([payment()], [payment({ receipts: undefined, moved, notice: notice({ between: true }) })]);
    expect(paymentCard(asTransfer)).toMatchObject({ kind: "between", transactionId: null });
    const [again] = mergeThread([{ ...asTransfer, receiptsGone: true }], [payment()]);
    expect(paymentCard(again)).toMatchObject({ kind: "out", status: "logged", category: "Food" });
  });
});
