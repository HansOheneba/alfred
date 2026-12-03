import { categoryInWords } from "@/lib/finance/categories";
import { vagueWord, type AskedMerchant } from "@/lib/finance/merchants";
import { simpleIncome, simpleIncomeAction, simpleLog, simpleLogAction } from "@/lib/finance/simple-log";
import type { SaidDay } from "@/lib/finance/said-day";
import type { FinanceAction } from "@/lib/finance/schemas";
import type { CategoryRecord } from "@/lib/finance/types";

/** A payment that search text describes, read by chat's own rules. */
export type SearchPayment = { type: "income" | "expense"; item: string; amount: string; currency: string; category: string; day?: SaidDay };

/**
 * What Activity's search can offer to log: only a clear amount with a clear
 * item (a spend whose category chat's rules know) or clear money in. Anything
 * unsure stays a search. A vague word ("shop 20") goes under the answer they
 * gave chat's question about it, or else only a category its own word names.
 */
export function searchPayment(text: string, ownCurrency: string, custom: readonly CategoryRecord[] = [], answered: (word: AskedMerchant) => string | null = () => null): SearchPayment | null {
  const income = simpleIncome(text, ownCurrency);
  if (income) return { type: "income", item: income.item, amount: income.amount, currency: income.currency, category: income.category };
  const spend = simpleLog(text, ownCurrency, custom);
  const vague = spend && vagueWord(spend.item, custom);
  const category = vague ? answered(vague) ?? categoryInWords(spend.item, "expense", custom) : spend?.category;
  if (!spend || !category) return null;
  return { type: "expense", item: spend.item, amount: spend.amount, currency: spend.currency, category, ...(spend.day ? { day: spend.day } : {}) };
}

/** The same create_transaction chat would send for it. */
export function searchPaymentAction(payment: SearchPayment, today: string): Extract<FinanceAction, { type: "create_transaction" }> | null {
  return payment.type === "income"
    ? simpleIncomeAction(payment)
    : simpleLogAction({ item: payment.item, amount: payment.amount, currency: payment.currency, category: payment.category, day: payment.day }, payment.category, today);
}

/** "Log 50 on Bolt" or "Log 3000 income": the amount as typed, without a currency. */
export function logLabel(payment: SearchPayment): string {
  const value = Number(payment.amount);
  const cents = Number.isInteger(value) ? 0 : 2;
  const figure = value.toLocaleString("en-US", { minimumFractionDigits: cents, maximumFractionDigits: cents });
  return payment.type === "income" ? `Log ${figure} income` : `Log ${figure} on ${payment.item}`;
}
