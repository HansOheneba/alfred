import { explicitExpenseCategory } from "@/lib/bank/reply";
import { LIMITS } from "@/lib/config";
import { normalizeCategory } from "@/lib/finance/categories";
import { canonicalizeAmount, toMinor } from "@/lib/finance/money";
import { daysIn, talksOfADay, type DayInText } from "@/lib/finance/said-day";
import type { FinanceAction } from "@/lib/finance/schemas";
import { currencyCode } from "@/lib/finance/simple-log";
import type { CategoryRecord } from "@/lib/finance/types";

type Log = Extract<FinanceAction, { type: "create_transaction" }>;
type Draft = Log["transactions"][number];
type Span = { start: number; end: number };
type SaidAmount = Span & { amount: string; currency?: string };
type Clause = Span & { amounts: SaidAmount[]; days: DayInText[]; name: string; separate: boolean };
type Sentence = Span & { clauses: Clause[]; days: DayInText[]; unsure: boolean; heading: boolean };
type Claim = { minor: number; currency: string; day: string | null; item: boolean };

export type Captured = { amounts: ReadonlySet<number>; dates: ReadonlySet<string> | null; currency: string };
export type NewSpends = { log: Log; claims: Claim[] };

const UNSURE = /\?|\b(?:maybe|perhaps|probably|not sure|unsure|no idea|might|i guess|i think|tomorrow)\b/i;
const ASKS_TO_LOG = /\b(?:can|could|will|would)\s+you\s+(?:please\s+)?(?:log|add|save|record|note|put)\b/i;
const NOT_A_NEW_SPEND = /^\s*(?:that|this|it)(?:['’]s|\s+(?:was|is))\b|\b(?:didn['’]?t|did not|never|haven['’]?t|loan|lent|borrow\w*|refund\w*|on behalf)\b/i;
const ANOTHER = /\b(?:another|different|separate|second|also|again|as well)\b/i;

const MONEY = String.raw`gh₵|₵|us\$|\$|€|£|₦|ghs|ghc|usd|eur|gbp|ngn|kes|ksh|zar|cedis?|dollars?|euros?|pounds?|naira`;
const AMOUNT = new RegExp(String.raw`(?<![\p{L}\d]|\d[.,])(?:(${MONEY})\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(k)?(?:\s*(${MONEY}))?(?![\p{L}\d]|[.,]\d)`, "giu");
const NOT_MONEY = /(?<![\d.,])(?:\d{1,2}(?::\d{2}|(?:st|nd|rd|th)\b)|\d{1,3}(?:\.\d+)?\s*(?:%|(?:percent|minutes?|mins?|hours?|hrs?|days?|nights?|weeks?|months?|years?|people|persons?|friends|kids|times|things|items|pieces|pcs|packs?|plates?|bottles?|bags?|lit(?:re|er)s?|kg|km|gb|mb|am|pm)\b))/gi;
const SENTENCE_END = /[\n;!?]+|\.(?!\d)/g;
const CLAUSE_START = /(?<!\d),|,(?!\d{3}(?!\d))|:(?!\d)|[&+]|\b(?:and|also|then|plus)\b/gi;
const DASH = /\s[-–—](?=\s)/g;

const FILLER = String.raw`and|also|then|plus|i|i['’]ve|we|spent|spend|paid|pay|bought|buy|got|get|just|again|another|for|on|of|to|a|an|the|my|in|total|altogether|all|both|it|was|is|that|this|these|please|log|add|record|save|can|could|you`;
const GENERIC = new RegExp(String.raw`(?<!\p{L})(?:${FILLER}|bills?|things?|stuff|items?|expenses?|payments?|purchases?|two|three|four)(?!\p{L})|[^\p{L}]`, "giu");
const BEFORE_NAME = new RegExp(String.raw`^(?:[^\p{L}\p{N}]|(?:${FILLER})(?![\p{L}'’]))+`, "iu");
const AFTER_NAME = new RegExp(String.raw`(?:[^\p{L}\p{N}]|(?<![\p{L}'’])(?:${FILLER}))+$`, "iu");
const OF_SOMETHING_ELSE = /\b(?:for|to|before|until|till|by)\b|['’]s\b/i;
const SMALL = new Set(["a", "an", "and", "the", "for", "on", "of", "to", "my", "with", "at", "from", "in", "expense", "payment", "spent", "paid"]);

const blank = (text: string, { start, end }: Span) => text.slice(0, start) + " ".repeat(end - start) + text.slice(end);
const inside = <T extends Span>(items: readonly T[], span: Span) => items.filter((item) => item.start >= span.start && item.end <= span.end);
const onlyDay = (days: readonly DayInText[]) => (new Set(days.map((day) => day.date)).size === 1 ? days[0].date : null);
const wordsOf = (value: string) => (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !SMALL.has(word));
const alike = (left: string, right: string) => left === right || left.length > 3 && right.length > 3 && (left.startsWith(right) || right.startsWith(left));

function cut(span: Span, starts: number[]): Span[] {
  const edges = [span.start, ...starts.filter((at) => at > span.start && at < span.end), span.end];
  return edges.slice(1).map((end, index) => ({ start: edges[index], end }));
}

function moneyIn(text: string): SaidAmount[] | null {
  const amounts: SaidAmount[] = [];
  for (const match of text.matchAll(AMOUNT)) {
    const [whole, prefix, digits, decimals = "", thousands, suffix] = match;
    const before = text.slice(0, match.index), after = text.slice(match.index + whole.length);
    const left = currencyCode(prefix), right = currencyCode(suffix);
    const signed = /[-–—\u2212]$/.test(before) && !(/\p{L}\s+[-–—]$/u.test(before) && !/\b(?:spent|paid|bought|cost)\s+[-–—]$/i.test(before) && /^\s*(?:$|[,.;&+\n]|and\b)/i.test(after));
    if (signed || /\d\s?[-–—\u2212]\s?$/.test(before) || left && right && left !== right) return null;
    const amount = canonicalizeAmount(Number(digits.replaceAll(",", "") + decimals) * (thousands ? 1000 : 1));
    if (amount) amounts.push({ amount, currency: left ?? right, start: match.index, end: match.index + whole.length });
  }
  return amounts;
}

function read(text: string, today: string): { sentences: Sentence[]; rest: string; looseDays: boolean } | null {
  const days = daysIn(text, today);
  if (!days) return null;
  const undated = days.reduce(blank, text);
  const rest = undated.replace(NOT_MONEY, (whole) => " ".repeat(whole.length));
  const amounts = moneyIn(rest);
  if (!amounts) return null;
  const nameOf = (span: Span) => inside(amounts, span).reduce(blank, rest).slice(span.start, span.end).replace(BEFORE_NAME, "").replace(AFTER_NAME, "").replace(/\s+/g, " ");
  const sentences = cut({ start: 0, end: text.length }, [...rest.matchAll(SENTENCE_END)].map((match) => match.index + match[0].length)).map((sentence): Sentence => {
    const pieces = cut(sentence, [...rest.slice(sentence.start, sentence.end).matchAll(CLAUSE_START)].map((match) => sentence.start + match.index))
      .flatMap((piece) => cut(piece, [...rest.slice(piece.start, piece.end).matchAll(DASH)].map((match) => piece.start + match.index)
        .filter((at) => inside(amounts, { start: piece.start, end: at }).length > 0 && inside(amounts, { start: at, end: piece.end }).length > 0)));
    const joined: Span[] = [];
    let open: number | null = null;
    for (const [index, piece] of pieces.entries()) {
      const next = pieces.slice(index + 1).find((later) => inside(amounts, later).length > 0);
      const amountFirst = next && !nameOf({ start: next.start, end: inside(amounts, next)[0].start });
      if (inside(amounts, piece).length > 0 || !joined.length && !next) joined.push({ start: open ?? piece.start, end: piece.end });
      else if (next && (!joined.length || !amountFirst || !nameOf(piece))) { open ??= piece.start; continue; }
      else joined[joined.length - 1].end = piece.end;
      open = null;
    }
    const clauses = joined.map((span): Clause => ({ ...span, amounts: inside(amounts, span), days: inside(days, span), name: nameOf(span), separate: ANOTHER.test(rest.slice(span.start, span.end)) }));
    const said = text.slice(sentence.start, sentence.end);
    return { ...sentence, clauses, days: inside(days, sentence), unsure: UNSURE.test(said) && !(ASKS_TO_LOG.test(said) && !UNSURE.test(said.replaceAll("?", ""))),
      heading: clauses.every((clause) => !clause.name.replace(GENERIC, "")) };
  });
  return { sentences, rest, looseDays: talksOfADay(undated) };
}

export function namesMoney(text: string, today: string, besides?: string): boolean {
  const said = (read(text, today)?.sentences ?? []).flatMap((sentence) => sentence.clauses.flatMap((clause) => clause.amounts.map((amount) => toMinor(amount.amount))));
  const known = besides ? toMinor(besides) : null;
  return said.some((amount) => amount !== known) && said.reduce((sum, amount) => sum + amount, 0) !== known;
}

function daySaid(clause: Clause, sentence: Sentence, sentences: readonly Sentence[]): string | null {
  const firm = (days: readonly DayInText[]) => days.filter((day) => day.firm);
  if (firm(clause.days).length) return onlyDay(firm(clause.days));
  const firstItem = sentence.clauses.find((other) => other.name && other.amounts.length)?.amounts[0].start ?? sentence.start;
  const lead = onlyDay(firm(sentence.days).filter((day) => day.end <= firstItem));
  if (lead || sentence.days.length) return lead;
  const at = sentences.indexOf(sentence);
  const heading = [...sentences.slice(0, at).reverse(), ...sentences.slice(at + 1)].find((other) => other.heading && firm(other.days).length);
  return heading ? onlyDay(firm(heading.days)) : null;
}

export function newSpends(input: { actions: readonly FinanceAction[]; text: string; today: string; currency: string; categories: readonly CategoryRecord[] }): NewSpends | null {
  const { text, today, currency, categories } = input;
  const asked = input.actions.filter((item) => item.type !== "chat");
  if (!asked.length || !asked.every((item): item is Log => item.type === "create_transaction") || NOT_A_NEW_SPEND.test(text)) return null;
  const reading = read(text, today);
  if (!reading) return null;
  const { sentences, rest, looseDays } = reading;
  const said = sentences.flatMap((sentence) => sentence.clauses.flatMap((clause) => clause.amounts.map((amount) => ({ ...amount, clause, sentence }))));
  const spoken = wordsOf(text);
  const heard = (value: string | null | undefined) => wordsOf(value ?? "").length > 0 && wordsOf(value ?? "").every((word) => spoken.some((other) => alike(word, other)));
  const fits = (draft: Draft, name: string) => wordsOf(draft.description).filter((word) => wordsOf(name).some((other) => alike(word, other))).length + (name ? 0.5 : 0);

  const free = new Set(said);
  const items: { draft: Draft; from: (typeof said)[number] }[] = [];
  for (const draft of asked.flatMap((item) => item.transactions)) {
    const [from] = [...free].filter((item) => item.amount === canonicalizeAmount(draft.amount)).sort((left, right) => fits(draft, right.clause.name) - fits(draft, left.clause.name));
    if (draft.transaction_type !== "expense" || !from) return null;
    free.delete(from);
    items.push({ draft, from });
  }
  const total = items.length > 1 ? items.find(({ draft, from }) => (!from.clause.name.replace(GENERIC, "") || rest[from.clause.end] === ":")
    && items.every((other) => other.from === from || !other.from.clause.separate)
    && toMinor(draft.amount) * 2 === items.reduce((sum, item) => sum + toMinor(item.draft.amount), 0)) : undefined;
  const kept = items.filter((item) => item !== total);
  if (kept.length > LIMITS.maxTransactionsPerMessage || kept.some(({ from }) => from.sentence.unsure)) return null;

  const mentioned = new Set(sentences.flatMap((sentence) => sentence.days.map((day) => day.date)));
  const dated = kept.some(({ draft }) => draft.date && draft.date !== today);
  const ownCategories = new Set(categories.map((category) => category.name));
  const transactions: Draft[] = [];
  const claims: Claim[] = [];
  for (const { draft, from: { clause, sentence, ...amount } } of kept) {
    const itsOwnWords = clause.amounts.length === 1 && (fits(draft, text) >= 1 || normalizeCategory(draft.description, "expense", categories) === explicitExpenseCategory(clause.name, categories)) ? clause.name.slice(0, 80) : "";
    const description = heard(draft.description) ? draft.description : itsOwnWords;
    if (!description) return null;
    const certain = daySaid(clause, sentence, sentences);
    const shared = clause.days.length ? null : onlyDay(sentence.days.filter((day) => day.firm));
    const own = clause.days.filter((day) => !OF_SOMETHING_ELSE.test(text.slice(clause.start, day.start)));
    const loose = onlyDay(own.filter((day) => day.date <= today));
    const believed = draft.date && (draft.date > today ? own.some((day) => day.date === draft.date) : draft.date === today || looseDays || mentioned.has(draft.date)) ? draft.date : null;
    const date = certain ?? (dated ? null : loose ?? shared) ?? believed ?? loose ?? shared ?? today;
    const spoke = amount.currency ?? (said.some((other) => other.currency === draft.currency) ? draft.currency : currency);
    const category = ownCategories.has(draft.category) ? draft.category : explicitExpenseCategory(description, categories) ?? draft.category;
    transactions.push({ ...draft, date, description, category, currency: spoke, payment_method: heard(draft.payment_method) ? draft.payment_method : "", notes: heard(draft.notes) ? draft.notes : "" });
    if (!clause.separate) claims.push({ minor: toMinor(draft.amount), currency: spoke, day: certain ?? (date === loose || date === shared ? date : null), item: true });
  }
  for (const { amount, currency: spoke, clause, sentence } of [...free, ...(total ? [total.from] : [])]) {
    if (!clause.separate && !clause.name.replace(GENERIC, "")) claims.push({ minor: toMinor(amount), currency: spoke ?? currency, day: daySaid(clause, sentence, sentences), item: false });
  }
  return { log: { ...asked[0], transactions }, claims };
}

export function repeatsCaptured({ claims }: NewSpends, captured: Captured): boolean {
  const near = claims.filter((claim) => claim.currency === captured.currency && (!claim.day || !captured.dates || captured.dates.has(claim.day)));
  return near.some((claim) => captured.amounts.has(claim.minor)) || captured.amounts.has(near.reduce((sum, claim) => sum + (claim.item ? claim.minor : 0), 0));
}

const ASKS_FOR_A_CHANGE = /^\s*(?:(?:please|pls|hey|alfred|ok|okay|also|and|can you|could you|i want to|i'd like to|let's)[\s,]+)*(?:set|create|make|change|update|add|delete|remove|cancel|stop|start|turn|rename|remind|move|put)\s+(?!(?:it|this|that|these|those|them)\b)\S/i;
const ABOUT_SOMETHING_ELSE = new Set<FinanceAction["type"]>([
  "create_bill", "update_bill", "set_bill_active", "delete_bill", "create_account", "update_account", "update_profile_settings", "update_reminder_settings",
  "update_notification_settings", "create_category", "delete_budget", "create_savings_goal", "update_savings_goal",
]);

export function asksForAnotherChange(actions: readonly FinanceAction[], text: string): boolean {
  const asked = actions.filter((item) => item.type !== "chat");
  return asked.length === 1 && ABOUT_SOMETHING_ELSE.has(asked[0].type) && !UNSURE.test(text) && ASKS_FOR_A_CHANGE.test(text);
}
