import { describe, expect, it } from "vitest";

import { chatChoiceSchema, chatDecisionSchema, chatTextSchema } from "@/lib/accounts/chat-request";
import { mergeThread as webMergeThread, withoutRemovedNotices as webWithoutRemovedNotices, type ThreadMessage } from "@/lib/accounts/thread";
import { cardAnswers as serverCardAnswers } from "@/lib/finance/said-day";
import { readLogCard as webReadLogCard } from "@/lib/web/log-card";

import { tabFor } from "../apps/mobile/src/lib/app-link";
import { readSaveCard } from "../apps/mobile/src/lib/log-card";
import { cardAnswers, mergeThread, newClientId, withoutRemovedNotices, type ChatMessage } from "../apps/mobile/src/lib/thread";

const message = (over: Partial<ChatMessage>): ChatMessage => ({ id: "m1", role: "assistant", text: "Hi", channel: "web", createdAt: "2026-12-10T10:00:00.000Z", clientId: null, ...over });
const asWeb = (messages: ChatMessage[]) => messages as unknown as ThreadMessage[];

describe("the app's chat thread", () => {
  it("makes client ids the chat route accepts, for text, cards and choices", () => {
    for (let i = 0; i < 50; i++) {
      const clientId = newClientId();
      expect(chatTextSchema.safeParse({ text: "50 cedis on lunch", clientId }).success).toBe(true);
      expect(chatDecisionSchema.safeParse({ decision: "confirm", actionId: "abcdefgh12", clientId }).success).toBe(true);
      expect(chatChoiceSchema.safeParse({ choice: "d:00000000-0000-0000-0000-000000000000:-", clientId }).success).toBe(true);
    }
  });

  it("names a card's buttons the way the web does", () => {
    for (const text of ["Log GH₵ 50 on lunch?", "12 Dec hasn't come yet. Is this from last year?", "Before I log this: the Food card is still open. Save it or drop it?"]) {
      expect(cardAnswers(text)).toEqual(serverCardAnswers(text));
    }
  });

  it("replaces the person's pending message with the saved one instead of showing both", () => {
    const pending = message({ id: "ios_1", role: "user", text: "lunch 50", clientId: "ios_1", status: "sending", createdAt: "2026-12-10T10:00:01.000Z" });
    const saved = message({ id: "uuid-user", role: "user", text: "lunch 50", clientId: "ios_1", createdAt: "2026-12-10T10:00:00.500Z" });
    const reply = message({ id: "uuid-reply", text: "Saved.", clientId: "ios_1", createdAt: "2026-12-10T10:00:02.000Z" });
    const thread = mergeThread([message({}), pending], [saved, reply]);
    expect(thread.map((item) => item.id)).toEqual(["m1", "uuid-user", "uuid-reply"]);
    expect(thread[1].status).toBe("sent");
  });

  it("keeps what only this phone knows when a refreshed copy of a message arrives", () => {
    const card = message({ clientId: "turn-0001", actionId: "action-1", settled: true });
    const photo = message({ id: "ios_2", role: "user", text: "📷 Screenshot", clientId: "ios_2", status: "failed", photo: "file:///photo.jpg", createdAt: "2026-12-10T10:01:00.000Z" });
    const thread = mergeThread([card, photo], [message({ clientId: "turn-0001", actionId: "action-1", text: "Save this?" })]);
    expect(thread[0]).toMatchObject({ settled: true, text: "Save this?" });
    expect(thread[1]).toMatchObject({ status: "failed", photo: "file:///photo.jpg" });
  });

  const turn = (n: number, over: Partial<ChatMessage>) => message({ id: `id-${n}-${over.role ?? "assistant"}`, clientId: `turn-000${n}`, createdAt: `2026-12-10T10:0${n}:00.000Z`, ...over });
  it.each<{ name: string; current: ChatMessage[]; incoming: ChatMessage[] }>([
    { name: "a reply that lands twice", current: [turn(1, { text: "old" })], incoming: [turn(1, { text: "new" })] },
    { name: "a card that ran out", current: [turn(1, { actionId: "a1" })], incoming: [turn(1, { cardExpired: true })] },
    { name: "a card refreshed without its id", current: [turn(1, { actionId: "a1", settled: true })], incoming: [turn(1, {})] },
    { name: "a chart missing from the refreshed copy", current: [turn(1, { chart: { kind: "categories", currency: "GHS", items: [] } })], incoming: [turn(1, { chart: null, text: "" })] },
    { name: "a failed message the server has", current: [turn(1, { role: "user", status: "failed" })], incoming: [turn(1, { role: "user" })] },
    { name: "a failed message Alfred answered", current: [turn(1, { role: "user", status: "failed" })], incoming: [turn(1, { role: "user" }), turn(1, {})] },
    { name: "a question and its answer saved in the same instant", current: [], incoming: [turn(1, {}), turn(1, { role: "user" })] },
    { name: "messages out of order", current: [turn(3, {})], incoming: [turn(2, {}), turn(1, {})] },
  ])("merges $name exactly as the web does", ({ current, incoming }) => {
    expect(mergeThread(current, incoming)).toEqual(webMergeThread(asWeb(current), asWeb(incoming)));
  });

  it("drops a bank notice the server took back, and only inside the span it read", () => {
    const notice = (n: number) => message({ id: `n${n}`, clientId: `bank_notice_${n}`, createdAt: `2026-12-10T10:0${n}:00.000Z` });
    const current = [notice(1), notice(3), message({ id: "m5", createdAt: "2026-12-10T10:05:00.000Z" })];
    const incoming = [message({ id: "m2", createdAt: "2026-12-10T10:02:00.000Z" })];
    const kept = withoutRemovedNotices(current, incoming);
    expect(kept.map((item) => item.id)).toEqual(["n1", "m5"]);
    expect(kept).toEqual(webWithoutRemovedNotices(asWeb(current), asWeb(incoming)));
  });
});

describe("a payment waiting on Confirm", () => {
  it.each([
    "Save this?\nSpent: GH₵60.00 · Food · Dinner · 3 Dec 2026",
    "Save this?\nMoney in: GH₵1,200.00 · Salary · 30 Nov 2026\n\nConfirm or cancel.",
    "That’s bigger than usual.\nSave it?\nPut aside: $20.00 · Savings · Holiday · 12 Jan 2026",
    "Save these?\n1. Spent: GH₵6.00 · Food · 3 Dec 2026\nSpent: GH₵7.00 · Food · 3 Dec 2026",
    "Spent: GH₵60.00 · Food · 3 Dec 2026",
    "Save this?\nSpent: GH₵60.00 · Food · yesterday",
    "Save this?\nSpent: GH₵60.00 · Food",
    "Set a Food budget of GH₵300?",
    "",
  ])("reads %j as the web does", (text) => {
    const web = webReadLogCard(text);
    const card = readSaveCard(text);
    expect(card?.items.map(({ paid, ...item }) => item)).toEqual(web ? [{ kind: web.kind, amount: web.amount, category: web.category, description: web.description, date: web.date }] : undefined);
  });

  const spent = (amount: string, over = {}) => ({ kind: "spent", amount, paid: null, category: "Food", description: null, date: "2026-12-03", ...over });

  it("reads several, with what was paid in another currency", () => {
    expect(readSaveCard("Save these 3 transactions?\n1. Spent: GH₵60.00 · Food · Dinner · 3 Dec 2026\n2. Spent: GH₵164.20 (paid USD 15.00) · Food · 3 Dec 2026\n3. Money in: GH₵1,200.00 · Salary · 1 Dec 2026")).toEqual({
      question: null,
      items: [spent("GH₵60.00", { description: "Dinner" }), spent("GH₵164.20", { paid: "USD 15.00" }), spent("GH₵1,200.00", { kind: "in", category: "Salary", date: "2026-12-01" })],
    });
  });

  it.each([
    ["Save this?", null],
    ["That's far more than you usually record. Is the amount right?", "That's far more than you usually record. Is the amount right?"],
    ["Chop Bar → Food?", null],
    ["Already saved:\n- GH₵60.00 · Food · Dinner · 3 Dec 2026\n\nSave these 2 transactions?", "Already saved:\n- GH₵60.00 · Food · Dinner · 3 Dec 2026"],
  ])("keeps only a question that says more than Save: %j", (asked, question) => {
    expect(readSaveCard(`${asked}\nSpent: GH₵60.00 · Food · 3 Dec 2026`)?.question).toBe(question);
  });

  it.each(["1. Spent: GH₵6.00 · Food · 3 Dec 2026", "2. Spent: GH₵6.00 · Food · 3 Dec 2026\n1. Spent: GH₵7.00 · Food · 3 Dec 2026", "Spent: GH₵6.00 · Food · 3 Dec 2026\nAnything else?"])("leaves %j as words", (listed) => {
    expect(readSaveCard(`Save these?\n${listed}`)).toBeNull();
  });
});

describe("an answer chip that opens a page", () => {
  it.each([["/activity", "/activity"], ["/budgets?category=Food", "/budgets"], ["/dashboard", "/dashboard"], ["/settings#goals", "/settings"], ["/chat", "/"], ["/accounts", null], ["/activity/export", null], ["/constructor", null]])("%s goes to %s", (href, tab) => {
    expect(tabFor(href)).toBe(tab);
  });
});
