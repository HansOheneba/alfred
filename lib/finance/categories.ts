import { LIMITS } from "@/lib/config";
import type { FinanceStore, NewBudget, NewCategory } from "@/lib/finance/store";
import type { CategoryRecord } from "@/lib/finance/types";
export type { CategoryRecord } from "@/lib/finance/types";

export const EXPENSE_CATEGORIES = [
  "Food",
  "Transport",
  "Utilities",
  "Rent & home",
  "Subscriptions",
  "Savings",
  "Investment",
  "Emergencies",
  "People",
  "Personal",
  "Social",
  "Fees",
  "Loan repayment",
  "Misc",
] as const;

export const INCOME_CATEGORIES = ["Salary", "Business", "Gift", "Refund", "Other"] as const;

export const AUTOMATIC_CATEGORY = { in: "Money in", out: "Money out" } as const;

export function isUncategorized(category: string): boolean {
  return category === AUTOMATIC_CATEGORY.in || category === AUTOMATIC_CATEGORY.out;
}

const NOT_SPENDING = new Set<string>(["Savings", "Investment"]);
export function countsAsSpending(category: string): boolean {
  return !NOT_SPENDING.has(category);
}

export function isSpending(entry: { type: string; category: string }): boolean {
  return entry.type === "expense" && countsAsSpending(entry.category);
}

export function isPutAside(entry: { type: string; category: string }): boolean {
  return entry.type === "expense" && !countsAsSpending(entry.category);
}

export function spendingSql(row = ""): string {
  return `(${row}direction='out' and ${row}category not in (${[...NOT_SPENDING].map((name) => `'${name}'`).join(",")}))`;
}
export const SPENDING_SQL = spendingSql();

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
export type TransactionType = "income" | "expense";

const EXPENSE_ALIASES: Record<string, ExpenseCategory> = {
  food: "Food",
  lunch: "Food",
  dinner: "Food",
  breakfast: "Food",
  groceries: "Food",
  grocery: "Food",
  restaurant: "Food",
  chop: "Food",
  snack: "Food",
  snacks: "Food",
  porridge: "Food",
  indomie: "Food",
  waakye: "Food",
  coffee: "Food",
  yam: "Food",
  kenkey: "Food",
  banku: "Food",
  fufu: "Food",
  jollof: "Food",
  "fried rice": "Food",
  rice: "Food",
  bread: "Food",
  kelewele: "Food",
  plantain: "Food",
  shawarma: "Food",
  burger: "Food",
  pizza: "Food",
  chicken: "Food",
  fish: "Food",
  eggs: "Food",
  tea: "Food",
  sobolo: "Food",
  transport: "Transport",
  uber: "Transport",
  yango: "Transport",
  trotro: "Transport",
  taxi: "Transport",
  fuel: "Transport",
  gas: "Transport",
  petrol: "Transport",
  okada: "Transport",
  bus: "Transport",
  ride: "Transport",
  utilities: "Utilities",
  utility: "Utilities",
  electricity: "Utilities",
  water: "Utilities",
  internet: "Utilities",
  data: "Utilities",
  airtime: "Utilities",
  ecg: "Utilities",
  bill: "Utilities",
  bills: "Utilities",
  rent: "Rent & home",
  housing: "Rent & home",
  house: "Rent & home",
  home: "Rent & home",
  "rent and home": "Rent & home",
  "house contribution": "Rent & home",
  landlord: "Rent & home",
  subscriptions: "Subscriptions",
  subscription: "Subscriptions",
  netflix: "Subscriptions",
  spotify: "Subscriptions",
  dstv: "Subscriptions",
  icloud: "Subscriptions",
  fee: "Fees",
  fees: "Fees",
  charges: "Fees",
  "momo fee": "Fees",
  "transaction fee": "Fees",
  "loan repayment": "Loan repayment",
  repayment: "Loan repayment",
  savings: "Savings",
  save: "Savings",
  investment: "Investment",
  investments: "Investment",
  invest: "Investment",
  invested: "Investment",
  investing: "Investment",
  "t-bill": "Investment",
  "t-bills": "Investment",
  tbill: "Investment",
  "treasury bill": "Investment",
  "treasury bills": "Investment",
  shares: "Investment",
  share: "Investment",
  stocks: "Investment",
  stock: "Investment",
  equities: "Investment",
  bonds: "Investment",
  etf: "Investment",
  "mutual fund": "Investment",
  pension: "Investment",
  emergencies: "Emergencies",
  emergency: "Emergencies",
  people: "People",
  loan: "People",
  support: "People",
  family: "People",
  parents: "People",
  mum: "People",
  mom: "People",
  dad: "People",
  personal: "Personal",
  cosmetics: "Personal",
  sneakers: "Personal",
  clothes: "Personal",
  clothing: "Personal",
  health: "Personal",
  medicine: "Personal",
  pharmacy: "Personal",
  toiletries: "Personal",
  haircut: "Personal",
  social: "Social",
  drinks: "Social",
  bar: "Social",
  party: "Social",
  outing: "Social",
  entertainment: "Social",
  misc: "Misc",
  miscellaneous: "Misc",
  other: "Misc",
};

const INCOME_ALIASES: Record<string, IncomeCategory> = {
  salary: "Salary",
  paycheck: "Salary",
  wage: "Salary",
  wages: "Salary",
  business: "Business",
  freelance: "Business",
  sales: "Business",
  gift: "Gift",
  present: "Gift",
  refund: "Refund",
  reimbursement: "Refund",
  other: "Other",
  misc: "Other",
};

function canonicalMatch<T extends string>(value: string, categories: readonly T[]): T | null {
  const match = categories.find((category) => category.toLowerCase() === value);
  return match ?? null;
}

export function normalizeCategory(raw: string, type: TransactionType, custom: readonly CategoryRecord[] = []): string | null {
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;
  const owned = custom.find((category) => category.type === type && category.name.toLowerCase() === key);
  if (owned) return owned.name;
  if (type === "expense") {
    return canonicalMatch(key, EXPENSE_CATEGORIES) ?? EXPENSE_ALIASES[key] ?? null;
  }
  return canonicalMatch(key, INCOME_CATEGORIES) ?? INCOME_ALIASES[key] ?? null;
}

export function categoryInWords(raw: string, type: TransactionType, custom: readonly CategoryRecord[] = []): string | null {
  const found = new Set((raw.toLowerCase().match(/[\p{L}\p{N}'’-]+/gu) ?? []).map((word) => normalizeCategory(word, type, custom)).filter((name): name is string => Boolean(name) && name !== "Misc" && name !== "Other"));
  return found.size === 1 ? [...found][0] : null;
}

export function categoryList(type: TransactionType, custom: readonly CategoryRecord[] = []): readonly string[] {
  const defaults = type === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  return [...defaults, ...custom.filter((category) => category.type === type).map((category) => category.name)];
}

export async function readCategories(store: FinanceStore, userId: string): Promise<CategoryRecord[]> {
  return store.listCategories ? (await store.listCategories(userId)).filter((category) => category.userId === userId) : [];
}

export function categoryPhrase(text: string, type: TransactionType, custom: readonly CategoryRecord[] = []): { item: string; category: string } | null {
  const match = /^(.+?)\s+(?:in|under|as|into)\s+(?:the\s+|my\s+)?(.+?)(?:\s+category)?$/iu.exec(text.trim());
  const category = match ? normalizeCategory(match[2], type, custom) : null;
  return match && category ? { item: match[1], category } : null;
}

export async function resolveCategory(store: FinanceStore, userId: string, raw: string, type: TransactionType): Promise<string | null> {
  return normalizeCategory(raw, type, await readCategories(store, userId));
}

export function validateCategoryName(raw: string, type: TransactionType, custom: readonly CategoryRecord[] = []): { ok: true; name: string } | { ok: false; message: string } {
  if (type !== "expense" && type !== "income") return { ok: false, message: "Choose an expense or income category." };
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name || name.length > 40 || /[\p{Cc}\p{Cf}]/u.test(raw) || !/^[\p{L}\p{N}][\p{L}\p{N} &'’().,\/-]*$/u.test(name)) {
    return { ok: false, message: "Use a category name of up to 40 letters, numbers, spaces or simple punctuation." };
  }
  if (normalizeCategory(name, type)) {
    return { ok: false, message: `That name already belongs to a built-in ${type} category or one of its aliases.` };
  }
  const existing = custom.find((category) => category.type === type && category.name.toLowerCase() === name.toLowerCase());
  if (!existing && Object.values(AUTOMATIC_CATEGORY).some((reserved) => reserved.toLowerCase() === name.toLowerCase())) {
    return { ok: false, message: "Alfred uses that name for payments with no category yet. Pick another." };
  }
  return { ok: true, name: existing?.name ?? name };
}

export function validCategoryBudget(row: NewCategory, name: string, budget: NewBudget): boolean {
  return row.type === "expense" && row.userId === budget.userId && budget.category.trim().replace(/\s+/g, " ").toLowerCase() === name.toLowerCase()
    && /^(?:0|[1-9]\d{0,11})\.\d{2}$/.test(budget.amount) && Number(budget.amount) > 0 && Number(budget.amount) <= LIMITS.maxMinor / 100
    && /^[A-Z]{3}$/.test(budget.currency) && /^\d{4}-(0[1-9]|1[0-2])$/.test(budget.period);
}
