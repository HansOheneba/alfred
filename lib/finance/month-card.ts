import { budgetMath } from "@/lib/finance/budgets";
import type { DateRange } from "@/lib/finance/dates";
import { AUTOMATIC_CATEGORY } from "@/lib/bank/ingest";
import { totalsByCategory, totalsByCurrency } from "@/lib/finance/summaries";
import type { BudgetRecord, TransactionRecord } from "@/lib/finance/types";

/** A category in the month card, with its budget when it has one this month. */
export type MonthCardRow = { label: string; category: string; minor: number; /** What to ask Alfred to list this row's payments. */ ask: string; budget?: { spentMinor: number; budgetMinor: number } };

/** "How's my month looking?" answered as a card: what came in, what went out, what's left and where it went. */
export type MonthCard = {
  kind: "month";
  currency: string;
  /** "December", or "1 to 7 Dec" for a range that isn't one month. */
  title: string;
  /** "1 – 7 Dec": the days the figures cover. */
  span: string;
  inMinor: number;
  outMinor: number;
  rows: MonthCardRow[];
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((month) => month.slice(0, 3));
const ROWS_SHOWN = 6;

const day = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT[Number(iso.slice(5, 7)) - 1]}`;

/** Payments logged from a text before they have a category read as Other, not as a category called "Money out". */
export const cardLabel = (category: string) => (category === AUTOMATIC_CATEGORY.out ? "Other" : category);

export function monthCard(input: { range: DateRange; today: string; currency: string; income: TransactionRecord[]; expenses: TransactionRecord[]; transactions: TransactionRecord[]; budgets: BudgetRecord[]; timeZone: string }): MonthCard {
  const { range, currency } = input;
  const end = range.end > input.today ? input.today : range.end;
  const oneMonth = range.start.slice(0, 7) === range.end.slice(0, 7) && range.start.endsWith("-01");
  const title = oneMonth ? MONTHS[Number(range.start.slice(5, 7)) - 1] : `${day(range.start)} to ${day(range.end)}`;
  const span = range.start === end ? day(end) : `${Number(range.start.slice(8, 10))}${range.start.slice(0, 7) === end.slice(0, 7) ? "" : ` ${SHORT[Number(range.start.slice(5, 7)) - 1]}`} – ${day(end)}`;
  const total = (rows: TransactionRecord[]) => totalsByCurrency(rows).find((item) => item.currency === currency)?.minor ?? 0;
  const period = oneMonth ? range.start.slice(0, 7) : null;
  const rows = totalsByCategory(input.expenses)
    .filter((item) => item.currency === currency)
    .slice(0, ROWS_SHOWN)
    .map((item): MonthCardRow => {
      const budget = period ? input.budgets.find((entry) => entry.period === period && entry.category === item.category && entry.currency === currency) : undefined;
      const math = budget ? budgetMath(budget, input.transactions, input.timeZone) : null;
      return { label: cardLabel(item.category), category: item.category, minor: item.minor, ask: `Show my ${item.category} payments from ${day(range.start)} to ${day(end)}`, ...(math && math.budgetMinor > 0 ? { budget: { spentMinor: math.spentMinor, budgetMinor: math.budgetMinor } } : {}) };
    });
  return { kind: "month", currency, title, span, inMinor: total(input.income), outMinor: total(input.expenses), rows };
}
