import type { ChatMessageRecord } from "@/lib/accounts/messages";
import { WEEKLY_GOAL } from "@/lib/milestones/progress";

/**
 * What the app does beyond the conversation, so Alfred can explain any of it
 * when someone asks ("What's this?"). Every Chat intent prefix the server
 * writes belongs to one of these; tests/features-known.test.ts checks that.
 */
export const FEATURES: readonly { name: string; intents: readonly string[]; text: string }[] = [
  {
    name: "Milestones",
    intents: ["milestone"],
    text: `A day counts once they check in: a payment they confirm, "Nothing to log", or "Looks right" on the day's automatic payments. Only the first check-in of a day counts. The weekly goal is ${WEEKLY_GOAL} days between Monday and Sunday. After a check-in, Chat shows a card with this week's days (like "1 of 7 days this week"; the goal is still ${WEEKLY_GOAL} of them), and Dashboard has a Milestones card with the week, the streak and badges. The streak is weeks in a row that reached the goal; weeks before their first check-in never break it. Badges: First Week (the goal reached once), 7 Check-ins (seven days in all), 4 Weeks in a Row. It's about keeping up the habit of logging, never about how much they spend. They can turn Milestones off in Settings, under Notifications; days still count while it's off.`,
  },
  {
    name: "Check-ins",
    intents: ["checkin"],
    text: "Reminders to log spending, once a day (evening) or three (morning, afternoon, evening), set in Settings, under Notifications; a tap opens a full-screen check-in. \"Nothing to log\" answers one when there's nothing new, and Alfred then shows their spending so far; when more check-ins are due that day, Alfred asks whether they should still come. If they go quiet, the reminders change over the next days, and stop after two weeks until they come back.",
  },
  {
    name: "Weekly letter",
    intents: ["weekly"],
    text: "On Sunday, a card in Chat sums up their week: how many payments they logged, how many days they checked in, what's left of this month's budgets, and the next bill coming up. After a quiet week it may ask whether to start fresh on Monday.",
  },
  {
    name: "Budget suggestions",
    intents: ["budget_offer"],
    text: "After a few payments in a category with no budget, Alfred offers a monthly budget from their real spending, with Set it and Change under it. Nothing is saved until they choose.",
  },
  {
    name: "Payments from bank texts",
    intents: ["bank"],
    text: "Payments read from their bank and mobile money texts are logged for them, or Alfred asks in Chat what one was for when it isn't clear. Each saved payment shows as a card with its amount and category.",
  },
  {
    name: "Automated logging",
    intents: ["setup"],
    text: "On iPhone only: they add the Send to Alfred shortcut, link it to their account, and turn on a Message automation for texts containing \"GHS\", set to Run Immediately, then make a small payment so setup can check a text comes through. After that, payment texts from their bank or mobile money are logged straight away, with no card to confirm. Money moving between their own accounts counts as their own money, not spending or income; only a fee counts as spending. When a text may repeat an earlier payment, Alfred asks in Chat, with Same one and Separate payment. Alfred can walk them through setup in Chat, a step at a time. If a payment text doesn't arrive, Settings → Automated logging says what went wrong: an old key (add the shortcut again and choose Replace) or an automation that runs without the message (set Send to Alfred's input to Shortcut Input).",
  },
  {
    name: "Something new",
    intents: ["announcement"],
    text: "A card in Chat telling them about a new feature, with Set it up and Not now under it.",
  },
  {
    name: "Needs attention",
    intents: ["sort"],
    text: "Payments Alfred couldn't file yet wait on the Needs attention list. Alfred goes through them in Chat, one place at a time.",
  },
  {
    name: "Account rules",
    intents: ["account-rule"],
    text: "Fixed rules for how one account's payments are filed, set with /rule commands; /rule help lists them.",
  },
  {
    name: "News from the Alfred team",
    intents: [],
    text: "Announcements and What's new cards the Alfred team posts in Chat, with Got it under them.",
  },
];

/** Intents of the conversation itself, not a feature: replies like chat:other, and the first welcome. */
export const CORE_INTENTS: readonly string[] = ["chat", "welcome"];

export const FEATURE_LINES = [
  "The app's features, so you can explain them when asked what something is, like a card in Chat. Answer such questions with chat, in plain words, from these and the conversation:",
  ...FEATURES.map((feature) => `${feature.name}: ${feature.text}`),
];

/** Card fields on a Chat message: everything but its words and bookkeeping. */
type CardField = Exclude<keyof ChatMessageRecord, "id" | "role" | "body" | "channel" | "createdAt" | "clientId" | "intent" | "ledgerChanged" | "newTopic" | "paymentNotice">;

const money = (minor: number, currency: string) => `${currency} ${(minor / 100).toFixed(2)}`;

/**
 * How a message with each card reads to the model. Adding a card to
 * ChatMessageRecord without a line here fails to compile, so Alfred always
 * knows what the person saw.
 */
const CARDS: { [K in CardField]-?: (card: NonNullable<ChatMessageRecord[K]>, text: string) => string } = {
  chart: (chart, text) => `${text} [Chart shown${"title" in chart ? `: ${chart.title}` : ""}]`,
  image: (_, text) => `[Picture they sent, with the words read from it] ${text}`,
  receipts: (receipts, text) => `${text} [Saved card: ${receipts.map((item) => `${item.item}, ${item.currency} ${item.amount}, ${item.category}`).join("; ")}]`,
  budgetOffer: (offer, text) => `${text} [Budget suggestion card: a monthly ${offer.category} budget of ${money(offer.minor, offer.currency)}, with Set it and Change]`,
  checkinAsk: (_, text) => `${text} [Check-ins card: whether today's later check-ins should still come]`,
  weekly: (weekly, text) => "card" in weekly
    ? `${text} [Weekly letter card, ${weekly.card.title}: ${weekly.card.rows.map((row) => `${row.label} ${row.value}`).join(", ")}]`
    : `${text} [Weekly letter: whether to start fresh on Monday, with Yes, start Monday]`,
  milestone: (_, text) => `[Milestones card] ${text}`,
  announcement: (id, text) => `[Something new card: ${id}] ${text}`,
  setupGuide: (guide, text) => `[Automated logging setup card, step ${guide.step}] ${text}`,
  moved: (_, text) => `[Transfer card] ${text}`,
  notice: (notice, text) => `[Payment notice from a ${notice.source} text, ${notice.direction === "in" ? "money in" : "money out"}] ${text}`,
  teamAnnouncement: (post, text) => `News from the Alfred team, “${post.title}”: ${text}`,
};

/** What the model reads for one Chat message: its words, with any card shown alongside. */
export function historyBody(item: Pick<ChatMessageRecord, "body" | CardField>): string {
  return (Object.keys(CARDS) as CardField[]).reduce(
    (text, field) => item[field] ? (CARDS[field] as (card: unknown, text: string) => string)(item[field], text) : text,
    item.body,
  );
}
