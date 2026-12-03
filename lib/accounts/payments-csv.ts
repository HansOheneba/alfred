import { readReportingTransactions, type FinanceStore } from "@/lib/finance/store";

const COLUMNS = ["date", "type", "amount", "currency", "category", "description", "payment_method", "notes"] as const;

/** Quotes every cell and neutralises spreadsheet formulas. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Someone's payments as a spreadsheet, oldest first. */
export async function paymentsCsv(store: FinanceStore, ownerId: string): Promise<string> {
  const rows = (await readReportingTransactions(store, ownerId))
    .filter((item) => item.status === "active")
    .sort((left, right) => left.transactionDate.localeCompare(right.transactionDate));
  const lines = [
    COLUMNS.join(","),
    ...rows.map((item) =>
      [item.transactionDate, item.type, item.amount, item.currency, item.category, item.description, item.paymentMethod, item.notes]
        .map((value) => csvCell(String(value ?? "")))
        .join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
