import { categoryPhrase, normalizeCategory } from "@/lib/finance/categories";
import { askedMerchant, vagueWord } from "@/lib/finance/merchants";
import { canonicalizeAmount } from "@/lib/finance/money";
import { dateOf, splitSaidDay, type SaidDay } from "@/lib/finance/said-day";
import { parseModelOutput, type FinanceAction } from "@/lib/finance/schemas";
import type { CategoryRecord } from "@/lib/finance/types";

/**
 * A spend written the short way: an amount and what it was for, in either
 * order, with an optional currency or emoji ("okada 7", "7 okada", "🍔 30",
 * "GH₵20 airtime", "netflix $15", "spent 30 on lunch"). These are read by rules,
 * without the model, so they're saved the same way every time.
 */
export type SimpleLog = {
  /** What it was for, as they wrote it (an emoji becomes its name). */
  item: string;
  amount: string;
  currency: string;
  /** The category the item belongs to, or null when nothing matches it. */
  category: string | null;
  /** Said plainly as a spend ("spent 30 on …"), so the whole name after "on" is the item, commands and all. */
  named?: boolean;
  /** The day it happened, said after its name ("on Monday"), which isn't part of the name. */
  day?: SaidDay;
};

const SYMBOLS: Record<string, string> = { "gh₵": "GHS", "₵": "GHS", ghc: "GHS", cedi: "GHS", cedis: "GHS", $: "USD", "us$": "USD", dollar: "USD", dollars: "USD", "€": "EUR", euro: "EUR", euros: "EUR", "£": "GBP", pound: "GBP", pounds: "GBP", "₦": "NGN", naira: "NGN", ksh: "KES" };

/** Food, rides and bills people send as a picture. */
const EMOJI: Record<string, [string, string]> = {
  "🍔": ["Burger", "Food"], "🍕": ["Pizza", "Food"], "🍗": ["Chicken", "Food"], "🍚": ["Rice", "Food"], "🍛": ["Rice", "Food"],
  "🍜": ["Noodles", "Food"], "🍞": ["Bread", "Food"], "🍟": ["Fries", "Food"], "🍳": ["Eggs", "Food"], "🥘": ["Food", "Food"],
  "🍲": ["Food", "Food"], "🥗": ["Salad", "Food"], "🍱": ["Food", "Food"], "🌯": ["Shawarma", "Food"], "🍌": ["Plantain", "Food"],
  "☕": ["Coffee", "Food"], "🥤": ["Drink", "Food"], "🛒": ["Groceries", "Food"], "🍺": ["Drinks", "Social"], "🍻": ["Drinks", "Social"],
  "🚕": ["Taxi", "Transport"], "🚖": ["Taxi", "Transport"], "🚌": ["Bus", "Transport"], "🚗": ["Ride", "Transport"], "⛽": ["Fuel", "Transport"],
  "🛵": ["Okada", "Transport"], "🏍️": ["Okada", "Transport"], "📱": ["Airtime", "Utilities"], "💡": ["Electricity", "Utilities"], "💊": ["Medicine", "Personal"],
  "💇": ["Haircut", "Personal"], "👕": ["Clothes", "Personal"], "🎬": ["Cinema", "Social"],
};

/** Words that make a short message something other than a spend: money in, plans, questions, commands, and a currency on its own ("GHC 1.00" is an amount, not a thing bought). */
const NOT_A_SPEND = /\b(?:budgets?|goals?|targets?|limits?|income|salary|wages?|paid me|got paid|received|refund(?:ed)?|loan|lent|lend|borrow(?:ed)?|owes?|owed|invest\w*|savings?|save|balance|total|left|remaining|last|first|top|show|list|undo|delete|remove|change|edit|fix|make|set|how|what|when|where|why|who|which|is|are|was|were|did|do|does|can|could|should|would|will|today|yesterday|tomorrow|week|month|year|days?|times?|items?|people|persons?|each|every|per|and|or|but|also|then|not|no|yes|ok|okay|spent|spend|paid|pay|bought|money|cash|something|ghs|ghc|gh₵|cedis?|usd|dollars?|eur|euros?|gbp|pounds?|ngn|naira|kes|ksh)\b/i;

/** Commands that are fine inside a name once the message says plainly it's a spend ("spent 3 on QA undo"). */
const COMMANDS = /\b(?:undo|delete|remove|change|edit|fix)\b/gi;

const AMOUNT = String.raw`(?:(gh₵|₵|us\$|\$|€|£|₦|ghs|ghc|usd|eur|gbp|ngn|kes|ksh)\s*)?(\d[\d,]*(?:\.\d{1,2})?)(?:\s*(ghs|ghc|cedis?|usd|dollars?|eur|euros?|gbp|pounds?|ngn|naira|kes|ksh)\b)?`;
const ITEM = String.raw`([\p{L}][\p{L}'’&-]*(?: [\p{L}][\p{L}'’&-]*){0,2}|\p{Extended_Pictographic}️?)`;
const LEAD = String.raw`(?:i\s+)?(?:just\s+)?(?:spent|paid|bought|buy|got)\s+`;

/** "spent 30 on …", "paid 20 for …": what follows is named as the thing bought. */
const NAMED_SPEND = new RegExp(String.raw`^${LEAD}\S+\s+(?:on|for)\s`, "iu");

/** After "spent 30 on", a name of up to eight words, digits allowed ("QA r12 maybe sanity"), kept whole. */
const NAME = String.raw`([\p{L}][\p{L}\p{N}'’&./#-]*(?: [\p{L}\p{N}][\p{L}\p{N}'’&./#-]*){0,7})`;
const NAMED_SHAPE = new RegExp(String.raw`^${LEAD}${AMOUNT}\s+(?:on|for)\s+${NAME}$`, "iu");

const SHAPES: { pattern: RegExp; item: number; amount: number }[] = [
  // "okada 7", "netflix $15", "spent 30 on lunch" is below.
  { pattern: new RegExp(String.raw`^(?:${LEAD})?${ITEM}\s*(?:for\s+)?${AMOUNT}$`, "iu"), item: 1, amount: 2 },
  // "7 okada", "GH₵20 airtime", "spent 30 on lunch", "paid 20 for airtime".
  { pattern: new RegExp(String.raw`^(?:${LEAD})?${AMOUNT}\s*(?:on\s+|for\s+)?${ITEM}$`, "iu"), item: 4, amount: 1 },
];

function currencyOf(prefix: string | undefined, suffix: string | undefined, own: string): string | null {
  const read = (value: string | undefined) => (value ? SYMBOLS[value.toLowerCase()] ?? value.toUpperCase() : undefined);
  const before = read(prefix), after = read(suffix);
  if (before && after && before !== after) return null;
  return before ?? after ?? own;
}

/** The single category a short item names, from their own categories first, then Alfred's words for each. */
function categoryFor(item: string, custom: readonly CategoryRecord[]): string | null {
  // A merchant or vague word Alfred asks about ("bolt", "bar") gets its likely category here; the save asks before it's kept.
  const merchant = askedMerchant(item) ?? vagueWord(item, custom);
  if (merchant) return merchant.likely;
  const whole = normalizeCategory(item, "expense", custom);
  if (whole) return whole;
  const found = new Set(item.split(/\s+/).map((word) => normalizeCategory(word, "expense", custom)).filter((name): name is string => Boolean(name)));
  return found.size === 1 ? [...found][0] : null;
}

/** Reads a short spend, or null when the message is anything else. */
export function simpleLog(text: string, ownCurrency: string, custom: readonly CategoryRecord[] = []): SimpleLog | null {
  const whole = text.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
  if (!whole || whole.length > 100 || /[?\n;:]/.test(whole)) return null;
  // "spent 26 on QA r16 snack on Monday": the day is when it happened, never part of the name.
  const dated = splitSaidDay(whole);
  const said = dated?.name ?? whole;
  const day = dated ? { day: dated.day } : {};
  // "spent 11 on lunch QA r12 food two", "spent 18 on QA r12 undo": the name is everything after "on",
  // and a command word inside it ("undo") is part of the name, never a command.
  const named = NAMED_SHAPE.exec(said);
  if (named) {
    const [, prefix, figure, suffix, rawItem] = named;
    if (NOT_A_SPEND.test(rawItem.replace(COMMANDS, ""))) return null;
    const amount = canonicalizeAmount(figure.replace(/,/g, ""));
    const currency = currencyOf(prefix, suffix, ownCurrency);
    if (!amount || !currency || !/^[A-Z]{3}$/.test(currency)) return null;
    const stated = categoryPhrase(rawItem, "expense", custom);
    const name = stated?.item ?? rawItem;
    return { item: name.charAt(0).toUpperCase() + name.slice(1), amount, currency, category: stated?.category ?? categoryFor(rawItem, custom), named: true, ...day };
  }
  if (said.length > 60) return null;
  for (const shape of SHAPES) {
    const match = shape.pattern.exec(said);
    if (!match) continue;
    // The amount's groups sit right after it: currency before, the figure, currency after.
    const [prefix, figure, suffix] = shape.amount === 1 ? [match[1], match[2], match[3]] : [match[2], match[3], match[4]];
    const rawItem = match[shape.item];
    if (!rawItem || NOT_A_SPEND.test(NAMED_SPEND.test(said) ? rawItem.replace(COMMANDS, "") : rawItem)) return null;
    const amount = canonicalizeAmount(figure.replace(/,/g, ""));
    const currency = currencyOf(prefix, suffix, ownCurrency);
    if (!amount || !currency || !/^[A-Z]{3}$/.test(currency)) return null;
    const emoji = EMOJI[rawItem.replace(/️$/, "")] ?? EMOJI[rawItem];
    if (/\p{Extended_Pictographic}/u.test(rawItem) && !emoji) return null;
    const stated = emoji ? null : categoryPhrase(rawItem, "expense", custom);
    const name = stated?.item ?? rawItem;
    const item = emoji ? emoji[0] : name.charAt(0).toUpperCase() + name.slice(1);
    return { item, amount, currency, category: emoji ? emoji[1] : stated?.category ?? categoryFor(rawItem, custom), named: false, ...day };
  }
  return null;
}

/** The save a short spend asks for, sent through the same path as the model's, on the day they said. */
export function simpleLogAction(log: SimpleLog, category: string, today: string): Extract<FinanceAction, { type: "create_transaction" }> | null {
  const parsed = parseModelOutput(JSON.stringify({
    type: "create_transaction",
    explicit: true,
    transactions: [{ transaction_type: "expense", amount: log.amount, currency: log.currency, category, description: log.item, date: log.day ? dateOf(log.day, today) : null, payment_method: null, notes: null }],
  }));
  return parsed.success && parsed.data.type === "create_transaction" ? parsed.data : null;
}

/**
 * Money in written the short way: "got paid 3000", "salary 3000", "3000 salary", "received 500",
 * "received 500 from a client". Read by rules, like a short spend. `named` is false when the message
 * doesn't say what it was for ("I received 10"), so chat asks before showing its card.
 */
export type SimpleIncome = { item: string; amount: string; currency: string; category: string; named: boolean };

const PAY_WORD = String.raw`(?:i\s+)?(?:just\s+)?(?:got\s+paid|paid\s+me|received|earned|salary|income|wages?|paycheck)`;
const INCOME_SHAPES = [
  new RegExp(String.raw`^${PAY_WORD}\s+${AMOUNT}$`, "iu"),
  new RegExp(String.raw`^${AMOUNT}\s+(salary|income|wages?|paycheck)$`, "iu"),
];
/** "received 500 from a client", "got 200 for the logo": what follows names where it came from. */
const INCOME_FROM = new RegExp(String.raw`^(?:i\s+)?(?:just\s+)?(?:received|earned)\s+${AMOUNT}\s+(?:from|for)\s+${NAME}$`, "iu");

export function simpleIncome(text: string, ownCurrency: string, custom: readonly CategoryRecord[] = []): SimpleIncome | null {
  const said = text.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
  if (!said || said.length > 60 || /[?\n;:]/.test(said)) return null;
  const from = INCOME_FROM.exec(said);
  if (from) {
    const amount = canonicalizeAmount(from[2].replace(/,/g, ""));
    const currency = currencyOf(from[1], from[3], ownCurrency);
    if (!amount || Number(amount) <= 0 || !currency || !/^[A-Z]{3}$/.test(currency)) return null;
    return { ...incomeFor(from[4], custom), amount, currency, named: true };
  }
  if (said.length > 40) return null;
  for (const pattern of INCOME_SHAPES) {
    const match = pattern.exec(said);
    if (!match) continue;
    const amount = canonicalizeAmount(match[2].replace(/,/g, ""));
    const currency = currencyOf(match[1], match[3], ownCurrency);
    if (!amount || Number(amount) <= 0 || !currency || !/^[A-Z]{3}$/.test(currency)) return null;
    // Pay, salary and wages are Salary, and say what it was; anything else that came in is Other until they say.
    const salary = /paid|salary|wage|paycheck/i.test(said);
    return { item: salary ? "Salary" : "Income", amount, currency, category: salary ? "Salary" : "Other", named: salary };
  }
  return null;
}

/** The name and income category for what they said money in was for: "a client" is Client, "gift" is Gift. */
export function incomeFor(purpose: string, custom: readonly CategoryRecord[] = []): { item: string; category: string } {
  const name = purpose.trim().replace(/^(?:a|an|the|my)\s+/i, "");
  const words = name.split(/\s+/).map((word) => normalizeCategory(word, "income", custom)).filter((value): value is string => Boolean(value));
  return { item: name.charAt(0).toUpperCase() + name.slice(1), category: normalizeCategory(name, "income", custom) ?? (new Set(words).size === 1 ? words[0] : "Other") };
}

/** Their answer to "What was it for?": a few words, never a new amount, question or command. */
export function incomePurpose(text: string): string | null {
  const said = text.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "").replace(/^(?:it was|it's|its|that was|for|from)\s+/i, "");
  if (!said || said.length > 40 || said.split(" ").length > 5 || /[\d?\n;:]/.test(said) || !/^\p{L}/u.test(said)) return null;
  return said;
}

/** The save money in asks for, through the same path as a short spend. */
export function simpleIncomeAction(income: Omit<SimpleIncome, "named">): Extract<FinanceAction, { type: "create_transaction" }> | null {
  const parsed = parseModelOutput(JSON.stringify({
    type: "create_transaction",
    explicit: true,
    transactions: [{ transaction_type: "income", amount: income.amount, currency: income.currency, category: income.category, description: income.item, date: null, payment_method: null, notes: null }],
  }));
  return parsed.success && parsed.data.type === "create_transaction" ? parsed.data : null;
}
