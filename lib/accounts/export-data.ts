import { zip } from "@/portability/archive.mjs";
import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";
import { csvCell } from "@/lib/accounts/payments-csv";

export const EXPORT_FILES: { file: string; table: string; owner: "id" | "owner_id" }[] = [
  { file: "about-you.csv", table: "profiles", owner: "id" },
  { file: "budgets.csv", table: "budgets", owner: "owner_id" },
  { file: "tracked-categories.csv", table: "tracked_categories", owner: "owner_id" },
  { file: "categories.csv", table: "custom_categories", owner: "owner_id" },
  { file: "bills.csv", table: "bills", owner: "owner_id" },
  { file: "goals.csv", table: "savings_goals", owner: "owner_id" },
  { file: "people.csv", table: "people", owner: "owner_id" },
  { file: "money-lent-and-borrowed.csv", table: "loans", owner: "owner_id" },
  { file: "investments.csv", table: "investments", owner: "owner_id" },
  { file: "investment-values.csv", table: "investment_values", owner: "owner_id" },
  { file: "investment-payments.csv", table: "investment_contributions", owner: "owner_id" },
  { file: "investment-holdings.csv", table: "investment_holdings", owner: "owner_id" },
  { file: "payee-categories.csv", table: "payee_rules", owner: "owner_id" },
  { file: "chats.csv", table: "messages", owner: "owner_id" },
  { file: "what-alfred-knows-about-you.csv", table: "about_me", owner: "owner_id" },
  { file: "how-alfred-talks-to-you.csv", table: "assistant_notes", owner: "owner_id" },
  { file: "pinned-charts.csv", table: "pinned_charts", owner: "owner_id" },
  { file: "check-ins.csv", table: "reminder_preferences", owner: "owner_id" },
  { file: "notifications.csv", table: "notification_preferences", owner: "owner_id" },
  { file: "chat-notifications.csv", table: "chat_message_notification_preferences", owner: "owner_id" },
  { file: "feedback.csv", table: "feedback", owner: "owner_id" },
];

const LINK_COLUMNS = /^(owner_id|user_id|conversation_id|bank_message_id)$/;
const SECRET_COLUMNS = /(_hash|_token|_epoch)$/;

type Row = Record<string, unknown>;

export type ExportSources = {
  rows: (table: string, owner: "id" | "owner_id") => Promise<Row[]>;
  payments: () => Promise<string>;
  screenshot?: (path: string) => Promise<Uint8Array | null>;
};

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function rowsCsv(rows: Row[]): string {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((name) => !LINK_COLUMNS.test(name) && !SECRET_COLUMNS.test(name));
  const lines = [columns.join(","), ...rows.map((row) => columns.map((name) => csvCell(text(row[name]))).join(","))];
  return `${lines.join("\r\n")}\r\n`;
}

export async function buildDataExport(sources: ExportSources): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const files: [string, Uint8Array][] = [["payments.csv", encoder.encode(await sources.payments())]];
  for (const { file, table, owner } of EXPORT_FILES) {
    const rows = await sources.rows(table, owner);
    if (!rows.length) continue;
    files.push([file, encoder.encode(rowsCsv(rows))]);
    if (table === "feedback" && sources.screenshot) {
      for (const row of rows) {
        const paths = Array.isArray(row.screenshots) ? (row.screenshots as unknown[]).filter((path): path is string => typeof path === "string") : [];
        for (const [index, path] of paths.entries()) {
          const bytes = await sources.screenshot(path);
          if (bytes) files.push([`feedback-screenshots/${text(row.id)}-${index + 1}.jpg`, bytes]);
        }
      }
    }
  }
  return zip(files);
}

export function databaseRows(settings: SupabaseSettings, ownerId: string): ExportSources["rows"] {
  return async (table, owner) => {
    const entry = EXPORT_FILES.find((item) => item.table === table && item.owner === owner);
    if (!entry) throw new Error("That table isn't part of the download.");
    const [present] = await query<{ present: boolean }>(settings, "select to_regclass($1) is not null as present", [`public.${entry.table}`]);
    if (!present?.present) return [];
    return query<Row>(settings, `select * from public.${entry.table} where ${entry.owner} = $1 order by 1`, [ownerId]);
  };
}
