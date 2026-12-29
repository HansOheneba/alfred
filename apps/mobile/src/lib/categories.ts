export const EXPENSE_CATEGORIES = [
  'Food', 'Transport', 'Utilities', 'Rent & home', 'Subscriptions', 'Savings', 'Investment',
  'Emergencies', 'People', 'Personal', 'Social', 'Fees', 'Loan repayment', 'Misc',
] as const;
export const INCOME_CATEGORIES = ['Salary', 'Business', 'Gift', 'Refund', 'Other'] as const;

export type Kind = 'expense' | 'income';
export const KIND_LABEL: Record<Kind, string> = { expense: 'Spending', income: 'Money in' };

export type CustomCategory = { categoryId: string; name: string; type: Kind };

const NOT_SPENDING = new Set<string>(['Savings', 'Investment']);
export const builtInCategories = (type: Kind): readonly string[] => (type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES);
const namesOf = (custom: readonly CustomCategory[], type: Kind) => custom.filter((item) => item.type === type).map((item) => item.name);

export function paymentCategories(input: { type: Kind; start: { type: Kind; category: string } | null; used: readonly string[]; custom: readonly CustomCategory[]; made: readonly string[] }): string[] {
  const { type, start, used, custom, made } = input;
  const own = namesOf(custom, type);
  const other = new Set<string>([...builtInCategories(type === 'expense' ? 'income' : 'expense'), ...namesOf(custom, type === 'expense' ? 'income' : 'expense')]);
  const current = start && start.type === type ? [start.category] : [];
  return [...new Set([...made, ...current, ...used.filter((item) => !other.has(item) || own.includes(item)), ...own, ...builtInCategories(type)])];
}

const BUDGET_CHOICES = 12;

export function budgetCategories(input: { used: readonly string[]; custom: readonly CustomCategory[]; taken: readonly string[] }): string[] {
  const { used, custom, taken } = input;
  const spending = new Set([...EXPENSE_CATEGORIES.filter((name) => !NOT_SPENDING.has(name)), ...namesOf(custom, 'expense')].map((name) => name.toLowerCase()));
  return [...new Set([...used, ...namesOf(custom, 'expense'), ...EXPENSE_CATEGORIES])]
    .filter((name) => spending.has(name.toLowerCase()) && !taken.includes(name))
    .slice(0, BUDGET_CHOICES);
}

export const fallbackCategory = (type: Kind) => (type === 'expense' ? 'Misc' : 'Other');

export function mergeTargets(category: Pick<CustomCategory, 'name' | 'type'>, custom: readonly CustomCategory[]): string[] {
  const fallback = fallbackCategory(category.type);
  const rest = [...builtInCategories(category.type), ...namesOf(custom, category.type)].filter((name) => name !== category.name && name !== fallback && !NOT_SPENDING.has(name));
  return [fallback, ...rest];
}

export const cleanName = (raw: string) => raw.trim().replace(/\s+/g, ' ');

export const matchingName = (typed: string, choices: readonly string[]) => choices.find((item) => item.toLowerCase() === cleanName(typed).toLowerCase()) ?? cleanName(typed);
