import { lunchUnits } from "@/lib/finance/example-money";


export type SetupStep = {
  key: "earned" | "spent" | "budgeted";
  label: string;
  done: boolean;
  href: string;
};

export type SetupFacts = {
  rows: readonly { type: "income" | "expense" }[];
  budgetCount: number;
};

export function setupRows(monthly: readonly { income: number; spent: number }[], recent: readonly { type: string }[]): SetupFacts["rows"] {
  const earned = monthly.some((month) => month.income > 0) || recent.some((row) => row.type === "income");
  const spent = monthly.some((month) => month.spent > 0) || recent.some((row) => row.type === "expense");
  return [...(earned ? [{ type: "income" as const }] : []), ...(spent ? [{ type: "expense" as const }] : [])];
}

export const chatWith = (text: string) => `/chat?question=${encodeURIComponent(text)}`;

export const firstSpendHref = (text: string) => `/chat?say=${encodeURIComponent(text)}`;

export const SET_BUDGET_IN_CHAT = chatWith("I want to set a budget ");

export function setupSteps({ rows, budgetCount }: SetupFacts): SetupStep[] {
  return [
    { key: "earned", label: "Record money you received", done: rows.some((row) => row.type === "income"), href: chatWith("I received ") },
    { key: "spent", label: "Log your first spend", done: rows.some((row) => row.type === "expense"), href: chatWith("Spent ") },
    { key: "budgeted", label: "Set a budget", done: budgetCount > 0, href: SET_BUDGET_IN_CHAT },
  ];
}

export const setupDone = (steps: readonly SetupStep[]) => steps.every((step) => step.done);

export function setupGreeting(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first ? `Hi ${first}, let's set up your month` : "Let's set up your month";
}

const LARGE = new Set(["NGN", "KES", "UGX", "TZS", "RWF", "XOF", "XAF", "JPY", "KRW", "INR", "PKR", "LKR", "BDT", "NPR", "IDR", "VND", "PHP", "HUF", "CLP", "COP", "ARS", "ISK", "MWK", "ZMW", "ETB", "CDF", "MMK", "KZT", "IRR", "IQD", "LAK", "KHR", "MNT", "PYG", "SLE", "GNF", "MGA", "BIF", "SOS", "SDG", "SSP", "LBP", "SYP", "UZS", "AMD", "DZD", "RSD", "MKD", "ALL", "JMD", "HTG", "DOP", "TWD", "THB", "RUB", "EGP", "MUR", "AFN", "NIO", "HNL", "CRC"]);
const ONE_TO_ONE = new Set(["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "NZD", "SGD", "KWD", "BHD", "OMR", "JOD", "PAB", "BSD", "BMD", "KYD", "FJD", "BND", "BWP", "NAD"]);

export function setupExamples(currency: string): string[] {
  const code = currency.toUpperCase();
  const [pay, show] = LARGE.has(code) ? [400_000, 4_500] : ONE_TO_ONE.has(code) ? [3_000, 15] : [4_000, 45];
  const lunch = lunchUnits(code);
  const n = (value: number) => value.toLocaleString("en-US");
  return [`Spent ${n(lunch)} on lunch`, `Got paid ${n(pay)}`, `Netflix ${n(show)}`];
}
