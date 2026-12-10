import type { FinanceAction, LookupQuery } from "@/lib/finance/schemas";

export type Progress = (step: string) => void;

const PERIODS: Record<string, string> = {
  today: "today's", yesterday: "yesterday's", this_week: "this week's", last_week: "last week's",
  this_month: "this month's", last_month: "last month's", this_year: "this year's",
};

function periodWords(action: { period?: string | null }): string {
  return action.period ? `${PERIODS[action.period] ?? ""} ` : "";
}

export function lookupStep(queries: LookupQuery[]): string {
  const first = queries[0];
  const named = queries.length === 1 ? first?.text?.trim() || first?.person?.trim() || first?.category?.trim() : null;
  const where = { transactions: "your records", bank_payments: "your bank texts", loans: "who owes what", notes: "what you've told me" }[first?.tool ?? "transactions"];
  return named ? `Looking up ${named.slice(0, 40)} in ${where}` : `Looking through ${queries.length > 1 ? "your records" : where}`;
}

export function actionStep(action: FinanceAction): string | null {
  switch (action.type) {
    case "get_spending_summary": return `Adding up ${periodWords(action)}spending`.replace("  ", " ");
    case "get_income_summary": return `Adding up ${periodWords(action)}income`.replace("  ", " ");
    case "get_financial_overview": return "Putting your month together";
    case "get_insights": return "Looking for patterns in your spending";
    case "get_budget_status": return "Checking your budgets";
    case "get_transaction_history": return "Finding those payments";
    case "show_chart": return "Drawing your chart";
    case "create_transaction": return "Recording that";
    case "correct_transaction": return "Finding that payment to change";
    case "delete_transaction": return "Finding that payment";
    case "record_loan": return "Updating who owes what";
    case "label_payments": return "Filing that payment";
    case "file_movements": return "Sorting those payments";
    case "ask_next": return "Finding the next one to ask about";
    case "set_budget": case "create_category": case "delete_budget": return "Getting your budget ready";
    default: return null;
  }
}

export function stepper(progress: Progress | null | undefined): Progress {
  let last = "";
  return (step) => {
    if (!progress || step === last) return;
    last = step;
    try { progress(step); } catch {}
  };
}
