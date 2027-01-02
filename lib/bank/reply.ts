import { applyLabel, titleCase, undoLabels, type IngestDeps, type Label } from "@/lib/bank/ingest";
import { NATURAL_HINT, labelChoiceText, labelFromCode, parseLabelCallback, questionFor, reviewRow } from "@/lib/bank/notify";
import { accountOf, payeeKey, purposeOf, sourceName } from "@/lib/bank/parse";
import { classifyPayee } from "@/lib/bank/payees";
import { holdFor } from "@/lib/bank/related";
import type { BankMessage, LabelChange } from "@/lib/bank/store";
import type { UserProfile } from "@/lib/config";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, normalizeCategory, readCategories } from "@/lib/finance/categories";
import type { CategoryRecord } from "@/lib/finance/types";
import { zonedYmd } from "@/lib/finance/dates";
import { findPerson, loanBalances } from "@/lib/finance/loans";
import type { LabelAnswer } from "@/lib/finance/schemas";
import { formatAmount, toMinor } from "@/lib/finance/money";
import { currencyCode } from "@/lib/finance/simple-log";
import { logError } from "@/lib/log";
import type { InlineButton } from "@/lib/telegram/client";
import { PAYMENT_NOTICE_STAYS_PENDING } from "./notice-policy";

const UNDO_WINDOW_MS = 30 * 60_000;
const MAX_LISTED = 40;

export type ResolvedLabel = { messageIds: string[]; label: Label };

export type WaitingPayments = {
  all: BankMessage[];
  recent: { message: BankMessage; change: LabelChange }[];
  listed: BankMessage[];
  lines: string[];
  current: BankMessage | null;
  currentNumber: number;
  exactQuestion?: boolean;
};

export type PaymentQuestionFocus = { currentMessageId?: string | null };

export type LabelResolver = (input: { text: string; waiting: WaitingPayments; profile: UserProfile }) => Promise<ResolvedLabel[]>;

function listLine(message: BankMessage, index: number, profile: UserProfile, debts: Map<string, string>, filedAs?: string, held?: string): string {
  const money = formatAmount(message.amount, message.currency);
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: profile.timezone }).format(
    new Date(message.occurredAt),
  );
  const payee = classifyPayee(message.counterparty);
  const name = message.counterparty ? titleCase(message.counterparty) : message.source === "gcb" ? "GCB card" : `${sourceName(message.source)} account (no payee named)`;
  const who =
    payee.kind === "channel" ? `${name} (sent to ${payee.channel}; the recipient isn't named)` : name;
  const debt = debts.get(message.id);
  const purpose = purposeOf(message);
  const owing = debt ? (message.direction === "in" ? ` · this person owes the user ${debt}` : ` · the user owes this person ${debt}`) : "";
  const filed = filedAs ? ` · JUST FILED as ${filedAs}` : "";
  const hold = held ? ` · may be ${held} that was on hold and is already counted; if the user says it's the same payment, use skip` : "";
  const account = accountOf(message.raw);
  return `${index + 1}. ${message.direction === "out" ? "OUT" : "IN"} ${money} ${message.direction === "out" ? "to" : "from"} ${who} · ${when}${account ? ` · account ending ${account}` : ""}${purpose ? ` · marked "${purpose}"` : ""}${owing}${hold}${filed}`;
}

export function filedAs(label: Label): string {
  if (label.kind === "category") return label.description ? `${label.category} · ${label.description}` : label.category;
  if (label.kind === "chip_in") return `${label.person ? `${label.person}'s` : "their"} share of ${label.category}`;
  if (label.kind === "refund") return `a refund under ${label.category}`;
  if (label.kind === "pass_through") return `money handled for ${label.person ?? "someone else"}`;
  if (label.kind === "transfer") return "the user's own money";
  if (label.kind === "skip") return "left out";
  if (label.kind === "lent") return "money the user lent";
  if (label.kind === "invest") return `money into ${label.investment ?? "an investment"}`;
  if (label.kind === "repaid") return "paying the user back";
  if (label.kind === "borrowed") return "money lent to the user";
  return "the user paying back a debt";
}

export async function waitingPayments(deps: IngestDeps, profile: UserProfile, focus: PaymentQuestionFocus = {}): Promise<WaitingPayments | null> {
  const all = oldestFirst(await deps.bank.listMessages(profile.profileId, "needs_label"));
  const explicit = focus.currentMessageId !== undefined;
  const recent = explicit ? [] : await justFiled(deps, profile);
  if (all.length === 0 && recent.length === 0) return null;
  const current = explicit
    ? all.find((item) => item.id === focus.currentMessageId) ?? null
    : [...all].filter((item) => item.askedAt).sort((left, right) => (right.askedAt ?? "").localeCompare(left.askedAt ?? ""))[0] ?? null;
  const oldest = all.slice(0, MAX_LISTED);
  if (current && !oldest.some((item) => item.id === current.id)) oldest.splice(MAX_LISTED - 1, 1, current);
  const listed = [...oldest, ...recent.map((item) => item.message)];
  const debts = new Map<string, string>();
  if (deps.loans && listed.some((message) => message.counterparty.trim())) {
    const balances = loanBalances(await deps.loans.list(profile.profileId));
    const owing = balances.filter((item) => Number(item.owe) > 0);
    for (const message of listed) {
      if (!message.counterparty.trim()) continue;
      const matched = findPerson(message.direction === "in" ? balances : owing, message.counterparty);
      const debt = message.direction === "in" && matched && Number(matched.owed) <= 0 ? null : matched;
      if (debt) debts.set(message.id, formatAmount(message.direction === "in" ? debt.owed : debt.owe, debt.currency));
    }
  }
  const holds = new Map<string, string>();
  for (const message of listed.filter((item) => item.kind === "hold_settle" && item.status === "needs_label")) {
    const hold = await holdFor(deps.bank, message);
    holds.set(message.id, hold?.counterparty ? `the ${titleCase(hold.counterparty)} card payment` : "a card payment");
  }
  return {
    all,
    recent,
    listed,
    lines: listed.map((message, index) =>
      listLine(message, index, profile, debts, recent.find((item) => item.message.id === message.id)?.change.filedAs, holds.get(message.id)),
    ),
    current,
    currentNumber: current ? listed.findIndex((item) => item.id === current.id) + 1 : 0,
    exactQuestion: explicit,
  };
}

async function justFiled(deps: IngestDeps, profile: UserProfile): Promise<WaitingPayments["recent"]> {
  const changes = await deps.bank.peekUndo(profile.profileId, new Date(deps.now.getTime() - UNDO_WINDOW_MS));
  const recent: WaitingPayments["recent"] = [];
  for (const change of changes ?? []) {
    const message = await deps.bank.getMessage(profile.profileId, change.messageId);
    if (message && message.status !== "needs_label") recent.push({ message, change });
  }
  return recent;
}

export function resolvedFrom(answers: LabelAnswer[], listed: BankMessage[]): ResolvedLabel[] {
  return answers
    .map((answer): ResolvedLabel | null => {
      const messageIds = [...new Set(answer.items)].map((number) => listed[number - 1]?.id).filter((id): id is string => Boolean(id));
      if (messageIds.length === 0) return null;
      if (answer.action === "skip") return { messageIds, label: { kind: "skip" } };
      if (answer.action === "own_transfer") return { messageIds, label: { kind: "transfer" } };
      if (answer.action === "pass_through") return { messageIds, label: { kind: "pass_through", person: answer.person ?? null, note: answer.description ?? null } };
      if (answer.action === "lent") return { messageIds, label: { kind: "lent", person: answer.person ?? null, note: answer.description ?? null } };
      if (answer.action === "repaid") return { messageIds, label: { kind: "repaid", person: answer.person ?? null } };
      if (answer.action === "borrowed") return { messageIds, label: { kind: "borrowed", person: answer.person ?? null, note: answer.description ?? null } };
      if (answer.action === "paid_back") return { messageIds, label: { kind: "paid_back", person: answer.person ?? null } };
      if (answer.action === "investment") return { messageIds, label: { kind: "invest", investment: answer.investment ?? answer.description ?? null } };
      if (!answer.category) return null;
      if (answer.action === "refund") return { messageIds, label: { kind: "refund", category: answer.category, description: answer.description ?? null } };
      if (answer.action === "chip_in") return { messageIds, label: { kind: "chip_in", category: answer.category, description: answer.description ?? null, person: answer.person ?? null } };
      return {
        messageIds,
        label: {
          kind: "category",
          category: answer.category,
          description: answer.description ?? null,
          forMonth: answer.for_month ?? null,
          ...(answer.included_fee ? { includedFee: answer.included_fee } : {}),
        },
      };
    })
    .filter((item): item is ResolvedLabel => item !== null);
}

export const UNMATCHED_LABEL =
  "I couldn't tell which waiting payments you meant. Name the person or the amount, like “the 125 from Kofi was a gift”, or ask “what are those?” to see them all.";

export type LabelReply = { text: string; next: BankMessage | null; buttons?: InlineButton[][]; filed?: boolean };

const MAX_SHOWN = 15;

export function waitingLine(message: BankMessage, profile: UserProfile): string {
  const money = formatAmount(message.amount, message.currency);
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: profile.timezone }).format(new Date(message.occurredAt));
  const named = message.counterparty && !/^gcb/i.test(message.counterparty) ? titleCase(message.counterparty) : null;
  const who = message.direction === "out" ? (named ? `to ${named}` : "on your GCB card") : named ? `from ${named}` : "onto your GCB card";
  return `${money} ${who} · ${day}`;
}

const LIST_QUERY = /^(?:what|which)\b.*\b(?:those|they|them|ones|payments?)\b|^(?:show|list)\b.*\b(?:them|those|payments?)\b|^(?:what's|whats) (?:left|pending|waiting)/i;
const ASK = /^(?:(?:no,?\s+)?i\s+mean\s+|ok(?:ay)?,?\s+|go\s+ahead,?\s+(?:and\s+)?|yes,?\s+|please\s+)?ask(?:\s+(?:me|away|now|them))?(?:\s+(?:your|the|those|my)\s+questions?)?(?:\s+(?:now|please))?\s*[.!]*$/i;
const UNDO = /^\s*(?:undo|undo (?:that|it|those|this)|revert (?:that|it))\s*[.!]?\s*$/i;

export function isLabelUndo(text: string): boolean { return UNDO.test(text); }

const EVERYTHING = /\b(?:the rest|the others|all the others|everything else|all (?:of )?(?:them|those|these)|remaining|both)\b/i;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const NOT_NAMES = new Set(
  [
    ...EXPENSE_CATEGORIES,
    ...INCOME_CATEGORIES,
    ...["was", "were", "with", "from", "going", "money", "that", "this", "those", "these", "them", "they", "everything", "every", "each"],
    ...["payment", "payments", "sent", "paid", "loan", "lent", "back", "rest", "others", "office", "snacks", "lunch", "airtime", "data", "fuel", "gift"],
  ].map((word) => word.toLowerCase()),
);

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+/g) ?? [];
}

function namesIt(said: string[], name: string): boolean {
  const tokens = words(name);
  return said.some((word) =>
    tokens.some((token) => token === word || (word.length >= 4 && !NOT_NAMES.has(word) && token.length >= 4 && token.slice(0, 3) === word.slice(0, 3))),
  );
}

type Pointer = "name" | "amount" | "date" | "everything";

function pointsAt(text: string, message: BankMessage, profile: UserProfile, now: Date): Pointer | null {
  const said = words(text);
  if (message.counterparty ? namesIt(said, message.counterparty) : message.source === "gcb" && (said.includes("gcb") || said.includes("card"))) return "name";
  const amounts = (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((value) => Number(value.replace(/,/g, "")));
  if (amounts.some((value) => Math.abs(value - Number(message.amount)) < 0.005)) return "amount";
  const occurred = new Date(message.occurredAt);
  const weekday = WEEKDAYS[new Date(`${zonedYmd(occurred, profile.timezone)}T12:00:00Z`).getUTCDay()];
  const day = zonedYmd(occurred, profile.timezone);
  if (said.some((word) => word.length >= 3 && word.slice(0, 3) === weekday && /^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?$/.test(word))) return "date";
  if (said.includes("today") && day === zonedYmd(now, profile.timezone)) return "date";
  if (said.includes("yesterday") && day === zonedYmd(new Date(now.getTime() - 86_400_000), profile.timezone)) return "date";
  if (EVERYTHING.test(text)) return "everything";
  return null;
}

async function alreadySorted(deps: IngestDeps, profile: UserProfile, text: string, waiting: BankMessage[]): Promise<string[]> {
  const said = new Set(words(text));
  const own = new Set([profile.preferredName, ...(await deps.bank.accountNames(profile.profileId))].flatMap(words));
  const waitingKeys = new Set(waiting.map((item) => payeeKey(item.counterparty)));
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const message of await deps.bank.listMessages(profile.profileId)) {
    const key = payeeKey(message.counterparty);
    if (message.status === "needs_label" || !key || seen.has(key) || waitingKeys.has(key)) continue;
    const tokens = words(message.counterparty);
    if (tokens.some((token) => own.has(token)) || !tokens.some((token) => token.length >= 3 && !NOT_NAMES.has(token) && said.has(token))) continue;
    seen.add(key);
    const rule = await deps.bank.getRule(profile.profileId, key);
    const filedUnder = rule ? `: I file them under ${rule.category}${rule.description ? ` · ${rule.description}` : ""}` : "";
    notes.push(`${titleCase(message.counterparty)} is already sorted${filedUnder}. Tell me if that should change.`);
    if (notes.length >= 3) break;
  }
  return notes;
}

function oldestFirst(messages: BankMessage[]): BankMessage[] {
  return [...messages].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
}

export async function askNext(deps: IngestDeps, profile: UserProfile): Promise<BankMessage | null> {
  const next = oldestFirst(await deps.bank.listMessages(profile.profileId, "needs_label"))[0] ?? null;
  if (next) await deps.bank.updateMessage(profile.profileId, next.id, { askedAt: deps.now.toISOString() });
  return next;
}

async function withNext(deps: IngestDeps, profile: UserProfile, text: string, intro: (remaining: number) => string): Promise<LabelReply> {
  const next = await askNext(deps, profile);
  if (!next) return { text, next: null };
  const remaining = (await deps.bank.listMessages(profile.profileId, "needs_label")).length;
  const question = await questionFor(deps.loans, profile, next, deps.people, deps.bank);
  return { text: `${text}\n\n${intro(remaining)}${question.text}`, next, buttons: [...question.buttons, ...reviewRow(remaining)] };
}

const nextIntro = (remaining: number) => (remaining > 1 ? `Next (${remaining - 1} more after this): ` : "Last one: ");

export async function askAgain(deps: IngestDeps, profile: UserProfile, message: BankMessage, intro = "Sorry, I didn't quite catch that."): Promise<LabelReply> {
  const remaining = (await deps.bank.listMessages(profile.profileId, "needs_label")).length;
  const question = await questionFor(deps.loans, profile, message, deps.people, deps.bank);
  return { text: `${intro}\n\n${question.text}`, next: message, buttons: [...question.buttons, ...reviewRow(remaining)] };
}

export async function currentQuestion(deps: IngestDeps, profile: UserProfile, focus: PaymentQuestionFocus = {}): Promise<{ message: BankMessage; buttons: InlineButton[][] } | null> {
  const explicit = focus.currentMessageId !== undefined;
  const asked = explicit ? [] : (await deps.bank.listMessages(profile.profileId, "needs_label")).filter((item) => item.askedAt);
  const message = explicit
    ? focus.currentMessageId ? await deps.bank.getMessage(profile.profileId, focus.currentMessageId) : null
    : asked.sort((left, right) => (right.askedAt ?? "").localeCompare(left.askedAt ?? ""))[0];
  if (!message || message.ownerId !== profile.profileId || message.status !== "needs_label") return null;
  const question = await questionFor(deps.loans, profile, message, deps.people, deps.bank);
  return { message, buttons: question.buttons };
}

export async function chooseLabel(deps: IngestDeps, profile: UserProfile, data: string, options: { learn?: boolean; messageId?: string; next?: boolean } = {}): Promise<{ said: string; reply: LabelReply } | null> {
  const choice = parseLabelCallback(data);
  if (options.messageId !== undefined && choice?.messageId !== options.messageId) return null;
  const message = choice ? await deps.bank.getMessage(profile.profileId, choice.messageId) : null;
  const label = message && choice ? labelFromCode(message, choice.code) : null;
  if (!message || !label) return null;
  if (label.kind === "skip" && message.kind !== "hold_settle" && message.status === "needs_label") {
    const question = await questionFor(deps.loans, profile, message, deps.people, deps.bank);
    return { said: "Leave this payment pending", reply: { text: PAYMENT_NOTICE_STAYS_PENDING, next: message, buttons: question.buttons } };
  }
  const said = message.kind === "hold_settle" && label.kind === "skip" ? "Yes, same payment" : labelChoiceText(label);
  const result = await applyLabel(deps, profile, message.id, label, options);
  if (!result.ok) return { said, reply: { text: result.text, next: null } };
  await deps.bank.saveUndo(profile.profileId, result.changes);
  const reply = options.next === false ? { text: `✓ ${result.text}`, next: null } : await withNext(deps, profile, `✓ ${result.text}`, nextIntro);
  return { said, reply: { ...reply, filed: true } };
}

export async function askNextReply(deps: IngestDeps, profile: UserProfile): Promise<LabelReply | null> {
  const count = (await deps.bank.listMessages(profile.profileId, "needs_label")).length;
  if (count === 0) return null;
  return withNext(deps, profile, count === 1 ? "One payment is waiting for a label." : `${count} payments are waiting for a label.`, () => "First: ");
}

export async function labelShortcut(deps: IngestDeps, profile: UserProfile, text: string): Promise<LabelReply | null> {
  if (isLabelUndo(text)) {
    const changes = await deps.bank.takeUndo(profile.profileId, new Date(deps.now.getTime() - UNDO_WINDOW_MS));
    if (changes) {
      const reopened = await undoLabels(deps, profile, changes);
      return withNext(deps, profile, `Undone. ${reopened === 1 ? "That payment is" : `Those ${reopened} payments are`} waiting for a label again.`, () => "");
    }
  }
  if (ASK.test(text.trim())) {
    const asked = await askNextReply(deps, profile);
    if (asked) return asked;
  }
  if (!LIST_QUERY.test(text.trim())) return null;
  const waiting = oldestFirst(await deps.bank.listMessages(profile.profileId, "needs_label"));
  if (waiting.length === 0) return null;
  if (waiting.length === 1) return withNext(deps, profile, "One payment is waiting for a label.", () => "");
  const shown = waiting.slice(0, MAX_SHOWN).map((message, index) => `${index + 1}. ${waitingLine(message, profile)}`);
  const more = waiting.length > MAX_SHOWN ? `\n…and ${waiting.length - MAX_SHOWN} more.` : "";
  return withNext(deps, profile, `${waiting.length} payments are waiting for a label:\n${shown.join("\n")}${more}\n\n${NATURAL_HINT}`, () => "First: ");
}

function purposeWords(text: string): string[] {
  return text.toLowerCase().replace(/[’]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) ?? [];
}

const SUBSCRIPTION_SERVICES = /\b(?:claude|chatgpt|chat gpt|openai|anthropic|netflix|spotify|youtube premium|apple music|apple one|icloud|google one|disney plus|showmax|starlink|prime video|canva|notion|cursor|github copilot)\b/;

function purposeEvidence(text: string, direction: BankMessage["direction"], custom: readonly CategoryRecord[] = []) {
  const words = purposeWords(text);
  const categories = new Set<string>();
  const spending = new Set<string>();
  let categoryText = text, spendingText = text;
  const named = new Set<string>();
  for (const category of [...custom].sort((left, right) => right.name.length - left.name.length)) {
    const name = category.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${name}(?=$|[^\\p{L}\\p{N}])`, "giu");
    if (!pattern.test(text)) continue;
    named.add(category.name);
    if (category.type === (direction === "in" ? "income" : "expense")) {
      categories.add(category.name);
      categoryText = categoryText.replace(pattern, "$1 ");
    }
    if (category.type === "expense") {
      spending.add(category.name);
      spendingText = spendingText.replace(pattern, "$1 ");
    }
  }
  for (const [source, type, found] of [
    [categoryText, direction === "in" ? "income" : "expense", categories],
    [spendingText, "expense", spending],
  ] as const) {
    const tokens = purposeWords(source);
    for (let index = 0; index < tokens.length; index++) {
      for (let length = 1; length <= 3 && index + length <= tokens.length; length++) {
        const category = normalizeCategory(tokens.slice(index, index + length).join(" "), type);
        if (category && category !== "Other" && category !== "Misc") found.add(category);
      }
    }
  }
  const said = words.join(" ");
  if (direction === "out" && SUBSCRIPTION_SERVICES.test(said)) {
    categories.add("Subscriptions");
    spending.add("Subscriptions");
  }
  if (/\b(?:school fees|tuition|education)\b/.test(said)) {
    categories.delete("Fees");
    spending.delete("Fees");
  }
  const kinds = new Set<Label["kind"]>();
  const semanticWords = new Set<string>();
  if (direction === "in") {
    const occasionMoney = /\b(?:birthday|christmas|graduation|anniversary|wedding) (?:money|cash)\b/.test(said)
      || /\b(?:money|cash)\b.{0,80}\bfor (?:my|our) (?:birthday|christmas|graduation|anniversary|wedding)\b/.test(said);
    const otherNature = /\b(?:loan|borrowed|repayment|repaid|refund|deposit|sales?|invoice|client|business|work|service|share|contribution|on behalf|someone else's)\b/.test(said);
    const thirdPartyFunds = /\b(?:holding|keeping|handling|passing on|pass through|on behalf of)\b/.test(said)
      || /\b(?:to|for) (?:my |our |the )?(?:grandma|grandmother|grandpa|grandfather|mum|mom|mother|dad|father|sister|brother|aunt|uncle|cousin|friend|wife|husband|daughter|son|child|children|parents?|someone else|them|him|her)\b/.test(said);
    if ((occasionMoney || /\bgifted (?:me|us)\b/.test(said)) && !otherNature && !thirdPartyFunds && !/\b(?:not|never|isn't|wasn't|hasn't|didn't)\b/.test(said)) categories.add("Gift");
    const rentalIncome = /\brental income\b/.test(said)
      || /\brent(?: money| payment)? from (?:my |our |the |a )?tenants?\b/.test(said)
      || /\btenants?\b.{0,48}\b(?:paid|paying|sent|transferred)\b.{0,32}\brent\b/.test(said);
    if (rentalIncome && !/\b(?:deposit|refund|returned|loan|borrowed|repayment|repaid|share|contribution|on behalf|not|never|hasn't|didn't)\b/.test(said)) {
      categories.add("Business");
      for (const word of ["rental", "income", "earnings"]) semanticWords.add(word);
    }
  }
  const returned = /\b(?:returned (?:the )?money i (?:had )?lent|returned (?:my|the) loan)\b/.test(said);
  const owedLater = !returned && /\b(?:owes? me|(?:will|'ll|going to|gonna|to) pay (?:me )?back|pay me back (?:later|soon|tomorrow|next)|i lent (?:it )?(?:to )?(?:him|her|them|a friend|my friend)|lent (?:it )?to (?:him|her|them|a friend|my friend))\b/.test(said);
  const oweLater = /\b(?:i owe|i'll pay (?:him|her|them) back|i will pay (?:him|her|them) back)\b/.test(said);
  const repayment = !owedLater && !oweLater && /\b(?:repaid|repayment|paying (?:me|them|him|her|you) back|paid (?:me|them|him|her|you) back|pay back|returned (?:the )?money i (?:had )?lent|returned (?:my|the) loan)\b/.test(said);
  if (repayment) kinds.add(direction === "in" ? "repaid" : "paid_back");
  else if (owedLater && direction === "out") kinds.add("lent");
  else if (oweLater && direction === "in") kinds.add("borrowed");
  else if (/\b(?:loan|borrowed|lent me|lent to me)\b/.test(said)) kinds.add(direction === "in" ? "borrowed" : "lent");
  if (/\b(?:my own|own money|between my accounts|between accounts)\b/.test(said)) kinds.add("transfer");
  if (/\b(?:skip|ignore|leave (?:it |this |that )?out|not a payment|same payment)\b/.test(said)) kinds.add("skip");
  if (/\b(?:pass through|someone else's|on behalf of|handling money for)\b/.test(said)) kinds.add("pass_through");
  if (/\b(?:invest|invested|investment)\b/.test(said)) kinds.add("invest");
  if (/\b(?:share|split|contribution|chipping in|chip in)\b/.test(said) && spending.size === 1) kinds.add("chip_in");
  else if (direction === "in" && spending.size === 0 && /\b(?:shared|split)\b/.test(said)) kinds.add("chip_in");
  if (words.some(word => normalizeCategory(word, "income") === "Refund") && spending.size === 1) kinds.add("refund");
  if ([...kinds].some(kind => LOAN_KINDS.has(kind))) {
    const rest = purposeWords(said.replace(/\b(?:loans?|lent|lend|lending|borrowed|borrow|repayment|repaid|pay(?:ing)? back|paid back)\b/g, " "));
    for (const [found, type] of [[categories, direction === "in" ? "income" : "expense"], [spending, "expense"]] as const) {
      for (const category of [...found]) {
        if (named.has(category)) continue;
        const stillSaid = rest.some((_, index) => [1, 2, 3].some(length => index + length <= rest.length && normalizeCategory(rest.slice(index, index + length).join(" "), type) === category));
        if (!stillSaid) found.delete(category);
      }
    }
  }
  const purposes = new Set([...categories].map(category => category === "Refund" ? "refund" : `category:${category}`));
  for (const kind of kinds) purposes.add(kind);
  return { words, categories, spending, kinds, purposes, semanticWords };
}

export function explicitExpenseCategory(text: string, custom: readonly CategoryRecord[] = []): string | null {
  const evidence = purposeEvidence(text, "out", custom);
  return !paymentPurposeUnclear(text, "out", custom) && evidence.purposes.size === 1 && evidence.categories.size === 1 ? [...evidence.categories][0] : null;
}

const SAID_AMOUNT = String.raw`(?:(gh₵|₵|us\$|[$€£₦]|[a-z]{3})\s*)?(\d[\d,]*(?:\.\d+)?)(?:\s*([a-z]{3,7}))?`;
const CORRECTS = /^(?:no\s*[,.!;:-]+\s*|no\s+(?=(?:it|that|this|put|file|change|make|move)\b)|(?:actually|sorry|oops)\b[\s,.!-]*)/i;
const POINTS = /^(?:(?:(?:it|that|this)(?:\s+one)?|(?:the\s+)?(?:payment|money))(?:['’]?s|\s+(?:was|is|should be))(?:\s+just)?(?:\s+(?:for|on))?|(?:please\s+)?(?:file|put|log|record|change|move|make|mark|label)\s+(?:it|this|that)(?:\s+(?:under|as|to|in|into|for))?)\s+/i;
const OPENS = /^(?:(?:was\s+)?for|on|under|(?:i\s+)?(?:just\s+)?(?:bought|got|paid(?:\s+for)?|spent\s+it\s+on))\s+/i;
const CLOSES = /[\s,.!]+(?:please|thanks|thank you)$/i;
const COMPANY = /\s+(?:with|at|from)\s+(?:(?:[Mm]y|[Tt]he|[Oo]ur|[Aa]|[Ss]ome)\s+)?(?:friends?|family|colleagues?|mum|mom|dad|parents|work|office|market|shop|\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+)?)$/u;
const BETWEEN = new Set(["and", "of", "for", "a", "an", "the", "my", "our", "some", "payment", "money"]);

export function answeredCategory(text: string, payment: Pick<BankMessage, "direction" | "amount" | "fee" | "currency">, custom: readonly CategoryRecord[] = []): { category: string; corrects: boolean } | null {
  if (hedgesPurpose(text)) return null;
  const { direction } = payment;
  const paid = toMinor(payment.amount);
  const isIts = (before: string | undefined, amount: string, after: string | undefined) => [paid, paid + toMinor(payment.fee)].includes(Math.round(Number(amount.replaceAll(",", "")) * 100))
    && [before, after].every((code) => !code || currencyCode(code) === payment.currency);
  const said = text.trim().replace(/[\s.!]+$/g, "").replace(CLOSES, "");
  const pointed = said.replace(CORRECTS, "")
    .replace(new RegExp(String.raw`^(?:the\s+)?${SAID_AMOUNT}(?=\s+(?:was|is)\s)`, "i"), (whole, ...[before, amount, after]) => isIts(before, amount, after) ? "it" : whole)
    .replace(new RegExp(String.raw`^((?:it|that|this)\s+(?:was|is))\s+${SAID_AMOUNT}(?=\s+(?:for|on)\s)`, "i"), (whole, ...[lead, before, amount, after]) => isIts(before, amount, after) ? lead : whole);
  const purpose = pointed.replace(POINTS, "").replace(OPENS, "").replace(COMPANY, "").toLowerCase();
  const type = direction === "in" ? "income" : "expense";
  const { categories, kinds } = purposeEvidence(purpose, direction, custom);
  const [category] = categories;
  if (categories.size !== 1 || kinds.size > 0 || category === "Refund") return null;
  const named = custom.find((item) => item.type === type && item.name === category)?.name.toLowerCase();
  const words = purposeWords((named ? purpose.replaceAll(named, " ") : purpose).replace(new RegExp(SUBSCRIPTION_SERVICES, "g"), " "));
  if (words[0] === "and" || words.includes("save")) return null;
  for (let index = 0; index < words.length;) {
    const length = [3, 2, 1].find((size) => index + size <= words.length && normalizeCategory(words.slice(index, index + size).join(" "), type)) ?? (BETWEEN.has(words[index]) ? 1 : 0);
    if (!length) return null;
    index += length;
  }
  return { category, corrects: pointed !== said || POINTS.test(pointed) };
}

export function paymentPurposeNeedsClassification(text: string, direction: BankMessage["direction"], custom: readonly CategoryRecord[] = []): boolean {
  return !paymentPurposeUnclear(text, direction, custom) && purposeEvidence(text, direction, custom).purposes.size === 0;
}

export function hedgesPurpose(text: string): boolean {
  const said = text.trim().toLowerCase().replace(/[’]/g, "'").replace(/[.!?,;:]+$/g, "").trim();
  if (/^(?:y|yes|yeah|yep|yup|n|no|nope|nah|ok|okay|sure|thanks|thank you|hmm|what|something|stuff|whatever|other|misc(?:ellaneous)?)$/.test(said)) return true;
  if (text.includes("?") || /\b(?:maybe|perhaps|not sure|unsure|no idea|not certain|can't remember|cannot remember|could be|i guess|i (?:do not|don't|dont) know|whether|or)\b/.test(said)) return true;
  return /\b(?:not|isn't|wasn't|never)\s+(?:a |an |my )?(?:birthday|gift|present|rent|loan|repayment)\b/.test(said);
}

export function paymentPurposeUnclear(text: string, direction: BankMessage["direction"], custom: readonly CategoryRecord[] = []): boolean {
  if (hedgesPurpose(text)) return true;
  const evidence = purposeEvidence(text, direction, custom);
  return evidence.purposes.size > 1 || /\b(?:probably|i think)\b/i.test(text) && evidence.purposes.size !== 1;
}

const LOAN_KINDS: ReadonlySet<Label["kind"]> = new Set(["lent", "borrowed", "repaid", "paid_back"]);

const PURPOSE_FILLER = new Set(["a", "an", "the", "it", "this", "that", "was", "is", "for", "to", "from", "of", "and", "payment", "money"]);

export function groundedPaymentLabel(text: string, message: BankMessage, label: Label, categories: readonly CategoryRecord[] = []): boolean {
  const custom = categories.filter(category => category.userId === message.ownerId);
  if (paymentPurposeUnclear(text, message.direction, custom)) return false;
  const evidence = purposeEvidence(text, message.direction, custom);
  if (evidence.purposes.size !== 1) return false;
  const category = "category" in label ? normalizeCategory(label.category, label.kind === "category" && message.direction === "in" ? "income" : "expense", custom) : null;
  if (label.kind === "category" ? !category || !evidence.categories.has(category) : !evidence.kinds.has(label.kind)) return false;
  if ((label.kind === "refund" || label.kind === "chip_in") && (!category || !evidence.spending.has(category))) return false;
  const details = "description" in label ? label.description : "note" in label ? label.note : "investment" in label ? label.investment : null;
  const own = new Set(evidence.words);
  const sourceWords = new Set(purposeWords(message.counterparty));
  const sameWord = (word: string) => PURPOSE_FILLER.has(word) || own.has(word) || sourceWords.has(word) || evidence.semanticWords.has(word)
    || Boolean(normalizeCategory(word, message.direction === "in" ? "income" : "expense", custom) && evidence.categories.has(normalizeCategory(word, message.direction === "in" ? "income" : "expense", custom)!));
  if (details && !purposeWords(details).every(sameWord)) return false;
  if ("person" in label && label.person && !purposeWords(label.person).every(word => own.has(word) || purposeWords(message.counterparty).includes(word))) return false;
  if (label.kind === "category" && label.forMonth && !text.includes(label.forMonth)) return false;
  if (label.kind === "category" && label.includedFee && (!/\bfee\b/i.test(text) || !text.includes(label.includedFee))) return false;
  return true;
}

export function proposableLabel(text: string, message: BankMessage, label: Label, context: string[] = [], categories: readonly CategoryRecord[] = []): boolean {
  const custom = categories.filter(category => category.userId === message.ownerId);
  if (label.kind === "skip" || paymentPurposeUnclear(text, message.direction, custom)) return false;
  const evidence = purposeEvidence(text, message.direction, custom);
  const category = "category" in label ? normalizeCategory(label.category, label.kind === "category" && message.direction === "in" ? "income" : "expense", custom) : null;
  const own = new Set([...evidence.words, ...purposeWords(message.counterparty), ...context.flatMap(purposeWords)]);
  const details = "description" in label ? label.description : "note" in label ? label.note : "investment" in label ? label.investment : null;
  if (label.kind === "category" || label.kind === "refund" || label.kind === "chip_in") {
    if (!category) return false;
    const named = (label.kind === "category" ? evidence.categories : evidence.spending);
    if (named.size === 0 && message.direction === "in" && label.kind !== "chip_in") return false;
    if (named.size > 0 ? !named.has(category) : !details || !purposeWords(details).some((word) => own.has(word) && !PURPOSE_FILLER.has(word)) || !purposeWords(details).every((word) => own.has(word) || PURPOSE_FILLER.has(word))) return false;
    if (evidence.kinds.size > 0 && !(label.kind === "refund" && evidence.kinds.has("refund")) && !(label.kind === "chip_in" && evidence.kinds.has("chip_in"))) return false;
  } else if (evidence.categories.size > 0 || [...evidence.kinds].some((kind) => kind !== label.kind)) {
    return false;
  }
  const allowed = (word: string) => PURPOSE_FILLER.has(word) || own.has(word) || evidence.semanticWords.has(word)
    || Boolean(category && normalizeCategory(word, message.direction === "in" ? "income" : "expense", custom) === category);
  if (details && !purposeWords(details).every(allowed)) return false;
  if ("person" in label && label.person && !purposeWords(label.person).every((word) => own.has(word))) return false;
  if (label.kind === "category" && (label.forMonth || label.includedFee)) return false;
  return true;
}

export function proposedLabelApplier(deps: IngestDeps, profile: UserProfile) {
  return async (items: { bankMessageId: string; label: Label }[]): Promise<{ text: string; filed: boolean }> => {
    const lines: string[] = [];
    const changes: LabelChange[] = [];
    for (const item of items) {
      const result = await applyLabel(deps, profile, item.bankMessageId, item.label);
      if (result.ok) changes.push(...result.changes.map((change) => ({ ...change, filedAs: filedAs(item.label) })));
      lines.push(result.text);
    }
    if (changes.length > 0) await deps.bank.saveUndo(profile.profileId, changes);
    return { text: lines.length === 1 ? lines[0] : lines.map((line) => `• ${line}`).join("\n"), filed: changes.length > 0 };
  };
}

export async function applyResolved(deps: IngestDeps, profile: UserProfile, text: string, resolved: ResolvedLabel[], waiting: WaitingPayments): Promise<LabelReply | null> {
  const categories = await readCategories(deps.ledger, profile.profileId);
  const current = waiting.current;
  const lines: string[] = [];
  const changes: LabelChange[] = [];
  const filed: BankMessage[] = [];
  const picked = resolved.flatMap((answer) => answer.messageIds);
  let dropped = 0;
  for (const answer of resolved) {
    for (const messageId of answer.messageIds) {
      if (changes.some((change) => change.messageId === messageId)) continue;
      const correcting = waiting.recent.find((item) => item.message.id === messageId);
      const message = correcting?.message ?? waiting.all.find((item) => item.id === messageId);
      if (!message || message.ownerId !== profile.profileId) continue;
      if (waiting.exactQuestion && messageId !== current?.id) {
        dropped += 1;
        continue;
      }
      if (waiting.exactQuestion && !groundedPaymentLabel(text, message, answer.label, categories)) {
        dropped += 1;
        continue;
      }
      const pointer =
        pointsAt(text, message, profile, deps.now) ?? (picked.length === 1 && (messageId === current?.id || correcting) ? "current" : null);
      if (!pointer) {
        dropped += 1;
        continue;
      }
      if (answer.label.kind === "skip" && (correcting || message.kind !== "hold_settle")) {
        lines.push(message.status === "needs_label" ? PAYMENT_NOTICE_STAYS_PENDING : "I haven't removed or changed that payment. Tell me what needs correcting.");
        continue;
      }
      if (correcting) await undoLabels(deps, profile, [correcting.change]);
      const learn = !waiting.exactQuestion && (pointer === "name" || (pointer === "current" && !correcting));
      const result = await applyLabel(deps, profile, messageId, answer.label, { learn });
      if (result.ok) {
        changes.push(...result.changes.map((change) => ({ ...change, filedAs: filedAs(answer.label) })));
        filed.push(message);
        lines.push(correcting ? `Fixed. ${result.text}` : result.text);
      } else if (correcting) {
        lines.push(`${result.text} I've taken off the earlier label, so it's waiting for one again.`);
      } else if (result.text !== "That one is already sorted.") {
        lines.push(result.text);
      }
    }
  }
  if (changes.length === 0 || dropped > 0) lines.push(...(await alreadySorted(deps, profile, text, waiting.all)));
  if (lines.length === 0) return null;
  if (changes.length > 0) await deps.bank.saveUndo(profile.profileId, changes);

  const body = lines.length === 1 ? lines[0] : lines.map((line) => `• ${line}`).join("\n");
  const undo = changes.length > 1 ? `\n\nSorted ${changes.length} payments. Say “undo” if I got any wrong.` : "";
  const reply = waiting.exactQuestion ? { text: `${body}${undo}`, next: null } : await withNext(deps, profile, `${body}${undo}`, nextIntro);
  return { ...reply, filed: changes.length > 0 };
}

export async function answerLabelReply(deps: IngestDeps, profile: UserProfile, text: string, resolve: LabelResolver): Promise<LabelReply | null> {
  const shortcut = await labelShortcut(deps, profile, text);
  if (shortcut) return shortcut;
  const waiting = await waitingPayments(deps, profile);
  if (!waiting) return null;
  let resolved: ResolvedLabel[];
  try {
    resolved = await resolve({ text, waiting, profile });
  } catch (error) {
    logError("label_reply", error);
    return null;
  }
  if (resolved.length === 0) return null;
  return applyResolved(deps, profile, text, resolved, waiting);
}
