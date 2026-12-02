import { lunchUnits } from "@/lib/finance/example-money";

/** Home's first-month checklist: three steps that tick themselves from what's saved. */

export type SetupStep = {
  key: "earned" | "spent" | "budgeted";
  label: string;
  done: boolean;
  /** Where tapping it goes: Tell Alfred, with the start of the sentence already typed. */
  href: string;
};

export type SetupFacts = {
  /** Every saved payment, any month. */
  rows: readonly { type: "income" | "expense" }[];
  /** Budgets with a limit and categories tracked without one: either counts as setting a budget. */
  budgetCount: number;
};

/**
 * What the checklist needs from Home's data. Home gets no full list of payments, only each
 * month's totals for the past year and its latest payments, so it reads both.
 */
export function setupRows(monthly: readonly { income: number; spent: number }[], recent: readonly { type: string }[]): SetupFacts["rows"] {
  const earned = monthly.some((month) => month.income > 0) || recent.some((row) => row.type === "income");
  const spent = monthly.some((month) => month.spent > 0) || recent.some((row) => row.type === "expense");
  return [...(earned ? [{ type: "income" as const }] : []), ...(spent ? [{ type: "expense" as const }] : [])];
}

export const chatWith = (text: string) => `/chat?question=${encodeURIComponent(text)}`;

/** Opens chat and sends this as their first message there, once: onboarding's one-tap first spend. */
export const firstSpendHref = (text: string) => `/chat?say=${encodeURIComponent(text)}`;

/** Every "Set a budget" that goes to chat starts the message, so it's clear what to say next. */
export const SET_BUDGET_IN_CHAT = chatWith("I want to set a budget ");

export function setupSteps({ rows, budgetCount }: SetupFacts): SetupStep[] {
  return [
    { key: "earned", label: "Record money you received", done: rows.some((row) => row.type === "income"), href: chatWith("I get paid ") },
    { key: "spent", label: "Log your first spend", done: rows.some((row) => row.type === "expense"), href: chatWith("Spent ") },
    { key: "budgeted", label: "Set a budget", done: budgetCount > 0, href: SET_BUDGET_IN_CHAT },
  ];
}

/** The checklist stays until all three are done; then the month's summary takes its place. */
export const setupDone = (steps: readonly SetupStep[]) => steps.every((step) => step.done);

/** "Hi Ama, let's set up your month", or without a name when there isn't one. */
export function setupGreeting(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first ? `Hi ${first}, let's set up your month` : "Let's set up your month";
}

/** Typical amounts per currency size, so the examples read like real ones wherever someone lives. */
const LARGE = new Set(["NGN", "KES", "UGX", "TZS", "RWF", "XOF", "XAF", "JPY", "KRW", "INR", "PKR", "LKR", "BDT", "NPR", "IDR", "VND", "PHP", "HUF", "CLP", "COP", "ARS", "ISK", "MWK", "ZMW", "ETB", "CDF", "MMK", "KZT", "IRR", "IQD", "LAK", "KHR", "MNT", "PYG", "SLE", "GNF", "MGA", "BIF", "SOS", "SDG", "SSP", "LBP", "SYP", "UZS", "AMD", "DZD", "RSD", "MKD", "ALL", "JMD", "HTG", "DOP", "TWD", "THB", "RUB", "EGP", "MUR", "AFN", "NIO", "HNL", "CRC"]);
const ONE_TO_ONE = new Set(["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "NZD", "SGD", "KWD", "BHD", "OMR", "JOD", "PAB", "BSD", "BMD", "KYD", "FJD", "BND", "BWP", "NAD"]);

/** Three things to tap that fill Tell Alfred in: a spend, a payday and a bill, sized for their currency. */
export function setupExamples(currency: string): string[] {
  const code = currency.toUpperCase();
  const [pay, show] = LARGE.has(code) ? [400_000, 4_500] : ONE_TO_ONE.has(code) ? [3_000, 15] : [4_000, 45];
  // Lunch comes from the same table as chat's examples, so Home and chat agree.
  const lunch = lunchUnits(code);
  const n = (value: number) => value.toLocaleString("en-US");
  return [`Spent ${n(lunch)} on lunch`, `Got paid ${n(pay)}`, `Netflix ${n(show)}`];
}
