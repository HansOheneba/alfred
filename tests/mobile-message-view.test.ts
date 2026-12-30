import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatPanel, lineUndone, receiptPhase } from "@/app/chat/chat-panel";
import { followUpsFor as webFollowUpsFor } from "@/app/chat/follow-ups";
import { revealedWords as webRevealedWords } from "@/app/chat/turn-stream";
import { exampleSpend } from "@/lib/finance/example-money";

import { followUpsFor, promptFor, startersFor } from "../apps/mobile/src/lib/follow-ups";
import { isSuggested, rowsOf, viewOf, type MessageView, type ThreadState } from "../apps/mobile/src/lib/message-view";
import type { ChatChoice, ChatMessage, SaveReceipt } from "../apps/mobile/src/lib/thread";
import { firstWords, revealedWords, textBlocks, wordCount } from "../apps/mobile/src/lib/words";

const NOW = Date.now();
const message = (over: Partial<ChatMessage>): ChatMessage => ({ id: "m1", role: "assistant", text: "Here you go.", channel: "web", createdAt: new Date(NOW - 3_600_000).toISOString(), clientId: "turn-0001", status: "sent", ...over });
const thread = (over: Partial<ThreadState>): ThreadState => ({ messages: [], choices: [], busy: false, revealing: null, lines: {}, filing: {}, trouble: {}, now: NOW, ...over });

const receipt: SaveReceipt = { transactionId: "t1", item: "Okada", amount: "7.00", currency: "GHS", category: "Transport", date: "2026-12-10" };
const budgetReceipt: SaveReceipt = { ...receipt, transactionId: "b1", item: "Food budget set to 300 for December", budget: { period: "2026-12", previous: null } };
const CARD = "Save this?\nSpent: GH₵60.00 · Food · Dinner · 3 Dec 2026";
const chart = { kind: "categories" as const, currency: "GHS", items: [{ label: "Food", minor: 5000 }] };
const month = { kind: "month" as const, currency: "GHS", title: "December", span: "1 – 7 Dec", inMinor: 0, outMinor: 5000, rows: [{ label: "Food", category: "Food", minor: 5000, ask: "Show my Food payments" }] };

/** What the web drew for the newest message and above the box, read from its markup. */
function onTheWeb(messages: ChatMessage[], choices: ChatChoice[][]) {
  const html = renderToStaticMarkup(createElement(ChatPanel, { ownerId: "fictional-owner", name: "Ama", currency: "GHS", initialMessages: messages as never, initialChoices: choices as never }));
  const newest = html.slice(html.lastIndexOf("<article"), html.lastIndexOf("</article>"));
  const above = html.slice(html.indexOf("composeArea"));
  const kind = [
    ["milestone", 'class="alfred-milestone '], ["month", 'class="alfred-month"'], ["user", "alfred-production-chat-user"], ["teamAnnouncement", "alfred-production-chat-announcement"],
    ["decision", "Alfred is waiting for your answer"], ["budgetOffer", "Alfred is suggesting a budget"], ["text", "alfred-production-chat-bubble"], ["receiptOnly", "alfred-production-chat-receipts"],
  ].find(([, mark]) => newest.includes(mark))?.[0];
  return {
    kind,
    note: newest.includes("Not saved") ? "notSaved" : null,
    canRetry: newest.includes("Not sent"),
    confirm: /is-primary[^>]*>([^<]+)</.exec(newest)?.[1] ?? null,
    receipts: newest.includes("alfred-production-chat-receipts"),
    weekly: newest.includes("alfred-production-chat-weekly"),
    chart: newest.includes("Spending by category"),
    choices: [...newest.matchAll(/class="alfred-chat-answer-chip( mt-2)?"[^>]*>([^<]+)</g)].map((match) => match[2].trim()),
    prompt: above.includes("Ways to start") ? "welcome" : above.includes("check-ins?") ? "checkin" : above.includes("Start fresh tomorrow?") ? "freshStart" : above.includes("Suggested follow-up") ? "followUps" : null,
  };
}

function inTheApp(messages: ChatMessage[], choices: ChatChoice[][]) {
  const state = thread({ messages, choices });
  const view = viewOf(messages.at(-1)!, state)!;
  const extras = "extras" in view ? view.extras : {};
  const taps = view.kind === "decision" ? view.choices : (extras.choices ?? []);
  return {
    kind: view.kind,
    note: view.kind === "text" ? view.note : null,
    canRetry: view.kind === "user" && view.canRetry,
    confirm: view.kind === "decision" ? view.answers.confirm : view.kind === "budgetOffer" ? "Set it" : null,
    receipts: Boolean(extras.receipts),
    weekly: Boolean(extras.weekly),
    chart: Boolean(extras.chart),
    choices: taps.map((item) => item.label),
    prompt: promptFor({ ...state, fresh: true }, true)?.kind ?? null,
  };
}

const mine = (over: Partial<ChatMessage> = {}) => message({ id: "u1", role: "user", text: "lunch 50", ...over });
const another: ChatChoice[][] = [[{ label: "Another category", choice: "m:a1:other" }]];
const cases: { name: string; kind: MessageView["kind"]; messages: ChatMessage[]; choices?: ChatChoice[][] }[] = [
  { name: "words", kind: "text", messages: [message({})] },
  { name: "words with a question", kind: "text", messages: [message({})], choices: [[{ label: "Yes, Food", choice: "d:1:p" }, { label: "All payments", href: "/activity" }]] },
  { name: "my message Alfred never answered", kind: "user", messages: [message({}), mine()] },
  { name: "my message that failed", kind: "user", messages: [mine({ status: "failed" })] },
  { name: "my message on its way", kind: "user", messages: [mine({ status: "sending" })] },
  { name: "my message from Telegram", kind: "user", messages: [mine({ channel: "telegram", clientId: null })] },
  { name: "a payment waiting on Confirm", kind: "decision", messages: [message({ text: CARD, actionId: "a1" })] },
  { name: "a card with other categories", kind: "decision", messages: [message({ text: "Bolt → Transport?", actionId: "a1" })], choices: another },
  { name: "a question with its own answers", kind: "decision", messages: [message({ text: "12 Dec hasn't come yet. Is this from last year?", actionId: "a1" })] },
  { name: "an answered card", kind: "text", messages: [message({ text: CARD, actionId: "a1", settled: true })] },
  { name: "a card that ran out", kind: "text", messages: [message({ text: CARD, actionId: null, cardExpired: true })] },
  { name: "a saved payment", kind: "text", messages: [message({ text: "Saved.", receipts: [receipt] })] },
  { name: "a saved budget", kind: "receiptOnly", messages: [message({ text: "Food budget set", receipts: [budgetReceipt] })] },
  { name: "an open budget offer", kind: "budgetOffer", messages: [message({ budgetOffer: { category: "Food", minor: 30000, currency: "GHS", open: true } })] },
  { name: "a closed budget offer", kind: "text", messages: [message({ budgetOffer: { category: "Food", minor: 30000, currency: "GHS", open: false } })] },
  { name: "a card on an offer", kind: "decision", messages: [message({ actionId: "a1", budgetOffer: { category: "Food", minor: 30000, currency: "GHS", open: true } })] },
  { name: "a category chart", kind: "text", messages: [message({ chart })] },
  { name: "the month", kind: "month", messages: [message({ chart: month, receipts: [receipt] })] },
  { name: "the weekly letter", kind: "text", messages: [message({ weekly: { card: { weekOf: "7 – 13 Dec", title: "A steady week", rows: [{ label: "Spent", value: "GHS 200" }] } } })] },
  { name: "the start-fresh question", kind: "text", messages: [message({ weekly: { fresh: true } })] },
  { name: "the check-in question", kind: "text", messages: [message({ checkinAsk: { date: "2026-12-10", slots: ["evening"] } })] },
  { name: "a milestone", kind: "milestone", messages: [message({ milestone: { kind: "goal", badge: null, title: "Weekly goal reached", sub: "Three days", streak: 1 } })] },
  { name: "a milestone on a month reply", kind: "milestone", messages: [message({ chart: month, milestone: { kind: "week", done: ["2026-12-08"], title: "One down", sub: "Two to go", chip: null } })] },
  { name: "a team post", kind: "teamAnnouncement", messages: [message({ teamAnnouncement: { title: "Hello", updates: [{ icon: "bell", heading: "Reminders", line: "Quieter." }] } })] },
  { name: "a read team post on a card", kind: "teamAnnouncement", messages: [message({ actionId: "a1", teamAnnouncement: { title: "Hello", gotIt: true } })] },
];

describe("which view a message gets", () => {
  it.each(cases)("$name is shown as on the web", ({ kind, messages, choices = [] }) => {
    const app = inTheApp(messages, choices);
    expect(app.kind).toBe(kind);
    expect(app).toEqual(onTheWeb(messages, choices));
  });

  it("leaves the buttons with the newest card, and never hands them back once it's answered", () => {
    const older = message({ text: CARD, actionId: "a1" });
    const newer = message({ id: "m2", clientId: "turn-0002", text: CARD, actionId: "a2", createdAt: new Date(NOW).toISOString() });
    const views = (messages: ChatMessage[]) => rowsOf(thread({ messages })).map(({ view }) => [view.kind, view.kind === "text" && view.note]);
    expect(views([older, newer])).toEqual([["text", "notSaved"], ["decision", false]]);
    expect(views([older, { ...newer, settled: true }])).toEqual([["text", "notSaved"], ["text", null]]);
    const html = renderToStaticMarkup(createElement(ChatPanel, { ownerId: "fictional-owner", name: "Ama", initialMessages: [older, { ...newer, settled: true }] as never }));
    expect(html.split("Not saved")).toHaveLength(2);
    expect(html).not.toContain("Alfred is waiting for your answer");
  });

  it("leaves out an answered card once the lines right after it say it's saved", () => {
    const card = message({ text: CARD, actionId: "a1", settled: true });
    const after = (item: string, over: Partial<ChatMessage> = {}) => rowsOf(thread({ messages: [card, message({ id: "m2", clientId: "turn-0002", text: "Saved.", createdAt: new Date(NOW).toISOString(), receipts: [{ ...receipt, item }], ...over })] })).map((row) => row.message.id);
    expect(after("Dinner")).toEqual(["m2"]);
    expect(after("Dinner", { receiptsGone: true })).toEqual(["m2"]);
    expect(after("Okada")).toEqual(["m1", "m2"]);
    expect(after("Dinner", { receipts: undefined })).toEqual(["m1", "m2"]);
  });

  it("holds back everything but the words while a reply appears, and a new milestone until after it", () => {
    const reply = message({ chart, receipts: [receipt] });
    const milestone = message({ id: "m2", createdAt: new Date(NOW).toISOString(), milestone: { kind: "goal", badge: null, title: "Weekly goal reached", sub: "", streak: 1 } });
    const arriving = thread({ messages: [reply, milestone], revealing: reply.id });
    expect(rowsOf(arriving).map((row) => row.view)).toEqual([{ kind: "arriving" }]);
    expect(rowsOf({ ...arriving, revealing: null }).map((row) => row.view.kind)).toEqual(["text", "milestone"]);
  });

  it("never offers to resend a photo as its words", () => {
    const failed = mine({ text: "📷 Screenshot", status: "failed" });
    expect(viewOf(failed, thread({ messages: [failed] }))).toEqual({ kind: "user", canRetry: false });
    const kept = { ...failed, photo: "file:///photo.jpg" };
    expect(viewOf(kept, thread({ messages: [kept] }))).toEqual({ kind: "user", canRetry: true });
    const read = { ...failed, text: "📷 Screenshot\nTotal GHS 84.50" };
    expect(viewOf(read, thread({ messages: [read] }))).toEqual({ kind: "user", canRetry: false });
  });

  it("offers no answers, retries or suggestions while a turn is on its way", () => {
    const question = message({});
    const busy = thread({ messages: [question], choices: another, busy: true });
    expect(viewOf(question, busy)).toEqual({ kind: "text", card: null, note: null, extras: {} });
    expect(promptFor({ ...busy, fresh: true }, true)).toBeNull();
    const failed = mine({ status: "failed" });
    expect(viewOf(failed, thread({ messages: [failed], busy: true }))).toEqual({ kind: "user", canRetry: false });
  });

  it("marks the same answers as suggested", () => {
    expect([{ label: "My own accounts", choice: "b:1:r" }, { label: "Yes", choice: "x" }, { label: "Salary", choice: "b:1:c0" }, { label: "Yes, open it", href: "/activity" }].map((item) => isSuggested(item as ChatChoice))).toEqual([true, true, false, false]);
  });
});

describe("a saved line", () => {
  it.each([true, false].flatMap((live) => [true, false].flatMap((ended) => [true, false].flatMap((undone) => [true, false].map((receiptsGone) => ({ live, ended, undone, receiptsGone }))))))("stands where the web puts it: %o", ({ live, ended, undone, receiptsGone }) => {
    const saved = message({ receipts: [receipt], ...(receiptsGone ? { receiptsGone } : {}) });
    const lines = undone ? { m1: "undone" as const } : live && !ended ? { m1: "counting" as const } : {};
    const view = viewOf(saved, thread({ messages: [saved], lines }));
    const web = receiptPhase({ live, ended, undone: lineUndone(saved as never, new Set(undone ? ["t1m1"] : [])) });
    expect(view).toMatchObject({ extras: { receipts: { phase: web } } });
  });
});

describe("what sits above the message box", () => {
  it("suggests what the web suggests", () => {
    for (const last of [undefined, { chart: null }, { chart }]) expect(followUpsFor(last)).toEqual(webFollowUpsFor(last as never));
  });

  it("starts a first chat with the web's example in the person's currency", () => {
    for (const currency of ["GHS", "USD", "GBP", "NGN", "PLN"]) expect(startersFor(currency)[0]).toEqual({ label: exampleSpend(currency), text: exampleSpend(currency), fill: true });
    expect(startersFor(undefined)[0]).toEqual({ label: "Spent on lunch", text: "Spent ", fill: true });
    expect(promptFor({ ...thread({}), fresh: true }, true)).toEqual({ kind: "welcome" });
  });

  it("waits for the conversation, and steps aside for a draft", () => {
    const state = thread({ messages: [message({})] });
    expect(promptFor({ ...state, fresh: false }, true)).toBeNull();
    expect(promptFor({ ...state, fresh: true }, false)).toBeNull();
    expect(promptFor({ ...thread({}), fresh: false }, true)).toBeNull();
  });
});

describe("Alfred's words", () => {
  it("shows bullet lines as a list between paragraphs", () => {
    expect(textBlocks("Your week:\n\n• Food 20\n• Fuel 10\n\nAll good.\nBye.")).toEqual([
      { list: false, lines: ["Your week:"] },
      { list: true, lines: ["Food 20", "Fuel 10"] },
      { list: false, lines: ["All good.\nBye."] },
    ]);
  });

  it("appear at the web's pace", () => {
    for (const total of [0, 1, 12, 80, 400]) for (const elapsed of [0, 24, 300, 1400, 5000]) expect(revealedWords(total, elapsed)).toBe(webRevealedWords(total, elapsed));
  });

  it("appear whole words at a time and end as the full text", () => {
    const text = "Your week:\n• Food  20\n• Fuel 10";
    expect(wordCount(text)).toBe(8);
    expect(firstWords(text, 3)).toBe("Your week:\n•");
    expect(firstWords(text, 8)).toBe(text);
  });
});
