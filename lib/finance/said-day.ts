import { addDays, isRealDate, toIso } from "@/lib/finance/dates";
import type { FinanceAction } from "@/lib/finance/schemas";

/** The day a spend happened, as said after its name: "yesterday", "on Monday", "on 1 Dec". */
export type SaidDay =
  | { kind: "today" }
  | { kind: "yesterday" }
  | { kind: "weekday"; weekday: number }
  | { kind: "date"; month: number; day: number };

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const WEEKDAY = String.raw`(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?`;
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;

const TRAILING: { pattern: RegExp; read: (match: RegExpExecArray) => SaidDay | null }[] = [
  { pattern: /\s+(today|yesterday)$/i, read: (match) => ({ kind: match[1].toLowerCase() as "today" | "yesterday" }) },
  { pattern: new RegExp(String.raw`\s+on\s+${WEEKDAY}$`, "i"), read: (match) => ({ kind: "weekday", weekday: WEEKDAYS.findIndex((name) => name.startsWith(match[1].toLowerCase().slice(0, 3))) }) },
  { pattern: new RegExp(String.raw`\s+on\s+(?:the\s+)?${DAY}(?:\s+of)?\s+${MONTH}$`, "i"), read: (match) => dayOfMonth(match[2], match[1]) },
  { pattern: new RegExp(String.raw`\s+on\s+${MONTH}\s+${DAY}$`, "i"), read: (match) => dayOfMonth(match[1], match[2]) },
];

function dayOfMonth(month: string, day: string): SaidDay | null {
  const said = { kind: "date" as const, month: MONTHS.indexOf(month.toLowerCase().slice(0, 3)) + 1, day: Number(day) };
  // Checked against a leap year, so 29 Feb is a day that exists.
  return isRealDate(toIso(2028, said.month, said.day)) ? said : null;
}

/** "QA r16 snack on Monday" is "QA r16 snack" on Monday; null when nothing comes before the day, or there's no day. */
export function splitSaidDay(text: string): { name: string; day: SaidDay } | null {
  for (const { pattern, read } of TRAILING) {
    const match = pattern.exec(text);
    const day = match && read(match);
    const name = match ? text.slice(0, match.index).trim() : "";
    if (day && name) return { name, day };
  }
  return null;
}

/**
 * The date of the day they said, on or before today. A day and month later in
 * the year stays this year's, ahead of today, so the save can ask about it.
 */
export function dateOf(day: SaidDay, today: string): string {
  if (day.kind === "today") return today;
  if (day.kind === "yesterday") return addDays(today, -1);
  if (day.kind === "weekday") {
    const [year, month, date] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
    return addDays(today, -((weekday - day.weekday + 7) % 7));
  }
  const date = toIso(Number(today.slice(0, 4)), day.month, day.day);
  // 29 Feb in a year without one is the 28th.
  return isRealDate(date) ? date : toIso(Number(today.slice(0, 4)), day.month, day.day - 1);
}

type Save = Extract<FinanceAction, { type: "create_transaction" }>;

/**
 * Every save, from rules or the model: a day left at the end of a name comes
 * out of it, and dates it when nothing else did. A spend dated later this year
 * moves to last year, and `ahead` is the day it said, for the save to ask about.
 */
export function withSaidDays(action: Save, today: string): { action: Save; ahead: string | null } {
  let ahead: string | null = null;
  const transactions = action.transactions.map((draft) => {
    const said = splitSaidDay(draft.description);
    const date = draft.date ?? (said ? dateOf(said.day, today) : null);
    const later = draft.transaction_type === "expense" && date !== null && date > today;
    if (later) ahead ??= date;
    return { ...draft, description: said?.name ?? draft.description, date: later ? yearBefore(date) : date };
  });
  return { action: { ...action, transactions }, ahead };
}

/** The same day a year earlier. */
export function yearBefore(date: string): string {
  const earlier = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
  return isRealDate(earlier) ? earlier : addDays(`${earlier.slice(0, 8)}01`, 27);
}

/** "5 Dec", as the question names it. */
function dayAndMonth(date: string): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1];
  return `${Number(date.slice(8, 10))} ${month.charAt(0).toUpperCase()}${month.slice(1)}`;
}

/** The question for a spend dated later this year, with last year's date on its card. */
export function aheadQuestion(date: string): string {
  return `${dayAndMonth(date)} hasn't come yet. Is this from last year?`;
}

/** What "No, it's coming up" says. */
export const AHEAD_NOT_SAVED = "Okay, I haven't saved it. Tell me again once you've spent it.";

export const AHEAD_ANSWERS = { confirm: "Yes, last year", cancel: "No, it's coming up" };
export const PLAIN_ANSWERS = { confirm: "Confirm", cancel: "Cancel" };
/** For "Before I log …: the … card is still open. Save it or drop it?" */
export const OPEN_CARD_ANSWERS = { confirm: "Save it", cancel: "Drop it" };

/** A card's two answers: its own for "hasn't come yet" and for an open card, Confirm and Cancel for every other. */
export function cardAnswers(text: string): { confirm: string; cancel: string } {
  const said = text.trim();
  if (/^\d{1,2} \w{3} hasn't come yet\. Is this from last year\?$/.test(said)) return AHEAD_ANSWERS;
  return /^Before I log .+ card is still open\. Save it or drop it\?$/.test(said) ? OPEN_CARD_ANSWERS : PLAIN_ANSWERS;
}
