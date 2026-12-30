import { addDays, isRealDate, toIso } from "@/lib/finance/dates";
import type { FinanceAction } from "@/lib/finance/schemas";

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
  return isRealDate(toIso(2028, said.month, said.day)) ? said : null;
}

export function splitSaidDay(text: string): { name: string; day: SaidDay } | null {
  for (const { pattern, read } of TRAILING) {
    const match = pattern.exec(text);
    const day = match && read(match);
    const name = match ? text.slice(0, match.index).trim() : "";
    if (day && name) return { name, day };
  }
  return null;
}

export function dateOf(day: SaidDay, today: string): string {
  if (day.kind === "today") return today;
  if (day.kind === "yesterday") return addDays(today, -1);
  if (day.kind === "weekday") {
    const [year, month, date] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
    return addDays(today, -((weekday - day.weekday + 7) % 7));
  }
  const date = toIso(Number(today.slice(0, 4)), day.month, day.day);
  return isRealDate(date) ? date : toIso(Number(today.slice(0, 4)), day.month, day.day - 1);
}

export type DayInText = { date: string; start: number; end: number; firm: boolean };

const DAY_NUMBER = String.raw`(?<![\d.,])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?`;
const FEW = ["two", "three", "four", "five", "six"];

const ANYWHERE: { pattern: RegExp; firm?: true; read: (match: string[], today: string) => string | null }[] = [
  { pattern: /\b(\d{4}-\d{2}-\d{2})\b/g, firm: true, read: ([, date]) => (isRealDate(date) ? date : null) },
  { pattern: /\bday before yesterday\b/gi, firm: true, read: (_, today) => addDays(today, -2) },
  { pattern: new RegExp(String.raw`\b(\d{1,2}|${FEW.join("|")}) days ago\b`, "gi"), firm: true, read: ([, count], today) => addDays(today, -(Number(count) || FEW.indexOf(count.toLowerCase()) + 2)) },
  { pattern: /\b(?:yesterday|last night)\b/gi, firm: true, read: (_, today) => addDays(today, -1) },
  { pattern: /\b(?:today|tonight|just now|this (?:morning|afternoon|evening))\b/gi, firm: true, read: (_, today) => today },
  { pattern: new RegExp(String.raw`\b(on|last)\s+(${WEEKDAYS.join("|")})\b`, "gi"), read: ([, lead, name], today) => {
    const date = dateOf({ kind: "weekday", weekday: WEEKDAYS.indexOf(name.toLowerCase()) }, today);
    return date === today && /last/i.test(lead) ? addDays(today, -7) : date;
  } },
  { pattern: new RegExp(String.raw`${DAY_NUMBER}(?:\s+of)?\s+${MONTH}\b`, "gi"), read: ([, day, month], today) => onDate(month, day, today) },
  { pattern: new RegExp(String.raw`\b${MONTH}\s+${DAY_NUMBER}\b(?![.,]?\d)`, "gi"), read: ([, month, day], today) => onDate(month, day, today) },
];

function onDate(month: string, day: string, today: string): string | null {
  const said = dayOfMonth(month, day);
  return said && dateOf(said, today);
}

export function daysIn(text: string, today: string): DayInText[] | null {
  const days: DayInText[] = [];
  let rest = text;
  for (const { pattern, firm, read } of ANYWHERE) {
    for (const match of rest.matchAll(pattern)) {
      const date = read(match, today);
      if (!date) return null;
      const end = match.index + match[0].length;
      days.push({ date, start: match.index, end, firm: Boolean(firm) && !/^['’]s\b/i.test(rest.slice(end)) });
    }
    rest = rest.replace(pattern, (whole) => " ".repeat(whole.length));
  }
  return days;
}

const SOME_DAY = new RegExp(String.raw`\b(?:${WEEKDAYS.join("|")}|${MONTH}|weeks?|weekend|months?|years?|ago|earlier|last|previous|other day|christmas|easter|eid)\b|\b\d{1,2}(?:st|nd|rd|th)\b`, "i");

export const talksOfADay = (text: string): boolean => SOME_DAY.test(text);

type Save = Extract<FinanceAction, { type: "create_transaction" }>;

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

export function yearBefore(date: string): string {
  const earlier = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
  return isRealDate(earlier) ? earlier : addDays(`${earlier.slice(0, 8)}01`, 27);
}

function dayAndMonth(date: string): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1];
  return `${Number(date.slice(8, 10))} ${month.charAt(0).toUpperCase()}${month.slice(1)}`;
}

export function aheadQuestion(date: string): string {
  return `${dayAndMonth(date)} hasn't come yet. Is this from last year?`;
}

export const AHEAD_NOT_SAVED = "Okay, I haven't saved it. Tell me again once you've spent it.";

export const AHEAD_ANSWERS = { confirm: "Yes, last year", cancel: "No, it's coming up" };
export const PLAIN_ANSWERS = { confirm: "Confirm", cancel: "Cancel" };
export const OPEN_CARD_ANSWERS = { confirm: "Save it", cancel: "Drop it" };

export function cardAnswers(text: string): { confirm: string; cancel: string } {
  const said = text.trim();
  if (/^\d{1,2} \w{3} hasn't come yet\. Is this from last year\?$/.test(said)) return AHEAD_ANSWERS;
  return /^Before I log .+ card is still open\. Save it or drop it\?$/.test(said) ? OPEN_CARD_ANSWERS : PLAIN_ANSWERS;
}
