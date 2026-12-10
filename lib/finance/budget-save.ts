import type { UserProfile } from "@/lib/config";
import { countsAsSpending, normalizeCategory, readCategories } from "@/lib/finance/categories";
import { zonedYmd } from "@/lib/finance/dates";
import { overCap } from "@/lib/finance/amount-cap";
import { amountProblem, canonicalizeAmount } from "@/lib/finance/money";
import { amountSchema, yearMonthSchema } from "@/lib/finance/schemas";
import { spokenMoney } from "@/lib/finance/spoken-money";
import type { FinanceStore } from "@/lib/finance/store";
import type { BudgetRecord, CategoryRecord } from "@/lib/finance/types";

export type BudgetInput = { category: string; amount: string; period: string };
export type BudgetSaved = { ok: true; budget: BudgetRecord; previous: string | null } | { ok: false; message: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthWord = (period: string) => MONTHS[Number(period.slice(5, 7)) - 1];

export const budgetLine = (budget: Pick<BudgetRecord, "category" | "amount" | "currency" | "period">) =>
  `${budget.category} budget set to ${spokenMoney(budget.amount, budget.currency)} for ${monthWord(budget.period)}`;

export function budgetCategory(raw: string, custom: readonly CategoryRecord[]): { ok: true; name: string } | { ok: false; message: string } {
  const name = normalizeCategory(raw, "expense", custom);
  if (name && !countsAsSpending(name)) return { ok: false, message: `${name} isn't spending, so it doesn't get a budget. Pick a spending category.` };
  if (name) return { ok: true, name };
  const income = normalizeCategory(raw, "income", custom);
  if (income) return { ok: false, message: `Budgets are for spending, and ${income} is money coming in. Pick a spending category.` };
  return { ok: false, message: "Pick one of your spending categories." };
}

export async function saveBudgetFor(
  store: FinanceStore,
  profile: Pick<UserProfile, "profileId" | "currency">,
  input: BudgetInput,
  now: Date,
  createId: () => string,
): Promise<BudgetSaved> {
  const amount = canonicalizeAmount(input.amount);
  if (!amount || !amountSchema.safeParse(amount).success || overCap(amount, profile.currency)) return { ok: false, message: amountProblem(input.amount, profile.currency, true) };
  if (!yearMonthSchema.safeParse(input.period).success) return { ok: false, message: "Pick a month for this budget." };
  const userId = profile.profileId;
  const category = budgetCategory(input.category, await readCategories(store, userId));
  if (!category.ok) return category;
  const currency = profile.currency;
  const existing = (await store.listBudgets(userId)).find((item) => item.period === input.period && item.category === category.name && item.currency === currency);
  const timestamp = now.toISOString();
  const budget = await store.saveBudget({
    budgetId: existing?.budgetId ?? createId(),
    userId,
    period: input.period,
    category: category.name,
    amount,
    currency,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  });
  return { ok: true, budget, previous: existing?.amount ?? null };
}

export type BudgetCommand = { category: string; amount: string; period: string };

const AMOUNT = String.raw`(?:[$€£₵]|gh₵|zł)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:zł|[a-z]{3})?`;
const CATEGORY = String.raw`([a-z][a-z &'-]{1,30}?)`;
const WHEN = String.raw`(?:\s+(?:for\s+)?(this month|next month|january|february|march|april|may|june|july|august|september|october|november|december))?`;
const SHAPES: { pattern: RegExp; category: number; amount: number; when: number }[] = [
  { pattern: new RegExp(String.raw`^(?:set\s+)?(?:a\s+|my\s+)?budget\s+(?:of\s+)?${AMOUNT}\s+(?:for|on)\s+${CATEGORY}${WHEN}$`, "iu"), amount: 1, category: 2, when: 3 },
  { pattern: new RegExp(String.raw`^set\s+(?:my\s+|the\s+)?${CATEGORY}(?:\s+budget)?\s+(?:to|at)\s+${AMOUNT}${WHEN}$`, "iu"), category: 1, amount: 2, when: 3 },
  { pattern: new RegExp(String.raw`^(?:my\s+)?${CATEGORY}\s+budget\s+(?:of\s+|to\s+|is\s+)?${AMOUNT}${WHEN}$`, "iu"), category: 1, amount: 2, when: 3 },
];

function periodFor(word: string | undefined, today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const key = (word ?? "this month").toLowerCase();
  if (key === "this month") return today.slice(0, 7);
  if (key === "next month") return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  const named = MONTHS.findIndex((name) => name.toLowerCase() === key) + 1;
  return `${named < month ? year + 1 : year}-${String(named).padStart(2, "0")}`;
}

export function budgetCommand(text: string, now: Date, timezone: string, custom: readonly CategoryRecord[] = []): BudgetCommand | null {
  const clean = text.trim().replace(/[.!]+$/, "").replace(/\s+/g, " ");
  if (clean.length > 80) return null;
  for (const shape of SHAPES) {
    const match = clean.match(shape.pattern);
    if (!match) continue;
    const raw = match[shape.category].trim();
    if (!normalizeCategory(raw, "expense", custom) && !normalizeCategory(raw, "income", custom)) return null;
    const amount = canonicalizeAmount(match[shape.amount]);
    if (!amount) return null;
    return { category: raw, amount, period: periodFor(match[shape.when], zonedYmd(now, timezone)) };
  }
  return null;
}
