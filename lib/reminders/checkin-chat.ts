import type { ChatMessageRecord, MessageLog } from "@/lib/accounts/messages";
import { drawChart, type ChartQuery, type DrawnChart } from "@/lib/finance/charts";
import type { TransactionRecord } from "@/lib/finance/types";
import type { ReminderKind } from "@/lib/reminders/due";

export type CheckinAsk = NonNullable<ChatMessageRecord["checkinAsk"]>;
export type CheckinAnswer = { date: string; slot: ReminderKind | null; later: ReminderKind[] };

const WHEN: Record<ReminderKind, string> = { morning: "this morning", commute: "this afternoon", evening: "this evening" };

/** The first look that has spending in it: today, then this week, then this month. */
const LOOKS: { query: ChartQuery; text: string }[] = [
  { query: { measure: "spending", by: "category", period: "today" }, text: "All right, nothing new. Here’s today so far:" },
  { query: { measure: "spending", by: "day", period: "this_week" }, text: "All right, nothing today. Here’s your week so far:" },
  { query: { measure: "spending", by: "week", period: "this_month" }, text: "All right, nothing today. Here’s your month so far:" },
];

/** Alfred's answer to "Nothing to log", worked out from the books with no model call. */
export function nothingReply(input: { transactions: TransactionRecord[]; userId: string; currency: string; today: string }): { text: string; chart?: DrawnChart } {
  for (const look of LOOKS) {
    const drawn = drawChart({ ...input, query: look.query });
    if (drawn.ok && drawn.chart.totalMinor > 0) return { text: look.text, chart: drawn.chart };
  }
  return { text: "All right, nothing today." };
}

const NOTHING_TODAY = /^(?:nothing(?: (?:to log|new|today|spent|to log today|spent today))?|no spending(?: today)?|i (?:didn['’]?t|did not) spend anything(?: today)?|didn['’]?t spend anything(?: today)?)[.!]*$/i;

/** A message that says only that there's nothing to log today, the same as the button. */
export function saysNothingToday(text: string): boolean {
  return NOTHING_TODAY.test(text.trim());
}

/** "this afternoon and this evening" */
export function laterWords(slots: ReminderKind[]): string {
  const words = slots.map((slot) => WHEN[slot]);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "";
}

export function keepAskingText(slots: ReminderKind[]): string {
  return `Should I still check in ${laterWords(slots)}?`;
}

const key = (answer: Pick<CheckinAnswer, "date" | "slot">) => `checkin_${answer.date.replace(/-/g, "")}_${answer.slot ?? "any"}`;

/**
 * Puts "Nothing to log" in the conversation with Alfred's reply and, when more
 * check-ins are due today, the question whether they should still come.
 * Each message has its own id, so a second tap never repeats them.
 */
export async function postNothingToLog(log: MessageLog, ownerId: string, answer: CheckinAnswer, reply: ReturnType<typeof nothingReply>): Promise<void> {
  const clientId = key(answer);
  await log.append({ ownerId, role: "user", channel: "web", body: "Nothing to log", clientId, intent: "checkin:nothing" });
  await log.append({ ownerId, role: "assistant", channel: "web", body: reply.text, clientId, intent: "checkin:nothing", ...(reply.chart ? { chart: reply.chart } : {}) });
  if (!answer.later.length) return;
  await log.append({
    ownerId, role: "assistant", channel: "web", body: keepAskingText(answer.later),
    clientId: `${clientId}_ask`, intent: "checkin:ask", checkinAsk: { date: answer.date, slots: answer.later },
  });
}

/** Their answer to the question, and Alfred's short reply. */
export async function postKeepAnswer(log: MessageLog, ownerId: string, date: string, keep: boolean, later: ReminderKind[]): Promise<void> {
  const clientId = `checkin_${date.replace(/-/g, "")}_${keep ? "keep" : "skip"}`;
  await log.append({ ownerId, role: "user", channel: "web", body: keep ? "Yes" : "No, skip today", clientId, intent: "checkin:keep" });
  const body = keep
    ? later.length ? `Okay, I’ll check in ${laterWords(later)}.` : "Okay."
    : "Okay, no more check-ins today.";
  await log.append({ ownerId, role: "assistant", channel: "web", body, clientId, intent: "checkin:keep" });
}

/** "Fewer check-ins", from the day-6 notification: Alfred says in chat what changed. */
export async function postFewerCheckins(log: MessageLog, ownerId: string, date: string, text: string): Promise<void> {
  await log.append({ ownerId, role: "assistant", channel: "web", body: text, clientId: `checkin_${date.replace(/-/g, "")}_fewer`, intent: "checkin:fewer" });
}

export const FRESH_START_REPLY = "Okay. From tomorrow, I’ll check in once, in the evening.";

/** "Yes, start Monday", under the Sunday letter. */
export async function postFreshStart(log: MessageLog, ownerId: string, date: string): Promise<void> {
  const clientId = `checkin_${date.replace(/-/g, "")}_fresh`;
  await log.append({ ownerId, role: "user", channel: "web", body: "Yes, start Monday", clientId, intent: "checkin:fresh" });
  await log.append({ ownerId, role: "assistant", channel: "web", body: FRESH_START_REPLY, clientId, intent: "checkin:fresh" });
}
