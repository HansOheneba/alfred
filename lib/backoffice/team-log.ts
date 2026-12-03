import { isDataSource, type DataSource } from "@/lib/backoffice/source";
import type { FeedbackStatus } from "@/lib/backoffice/feedback";

/** Who on the team did what, one row per change. */
export type TeamLogKind = "let_in" | "took_back" | "sent_again" | "feedback_status" | "feedback_note" | "changed_limit";

/** What a team action writes to the log. */
export type TeamLogWrite =
  | { kind: "let_in"; email: string; emailed: boolean }
  | { kind: "sent_again"; email: string; emailed: boolean }
  | { kind: "took_back"; email: string }
  | { kind: "feedback_status"; preview: string; status: FeedbackStatus }
  | { kind: "feedback_note"; preview: string }
  | { kind: "changed_limit"; usd: number };

export type TeamLogEntry = TeamLogWrite & { id: string; actorId: string; actorName: string; at: string; source: DataSource };

export type TeamLogRow = { id: string; actor_id: string; actor_name: string | null; kind: TeamLogKind; subject: string; detail: Record<string, unknown> | null; created_at: Date };

const STATUS_WORD: Record<FeedbackStatus, string> = { new: "New", seen: "Seen", done: "Done" };

/** The sentence after the person's name, for each kind of change. */
export const SENTENCE: { [K in TeamLogKind]: (entry: Extract<TeamLogWrite, { kind: K }>) => string } = {
  let_in: (entry) => `let in ${entry.email}`,
  took_back: (entry) => `took back the invite for ${entry.email}`,
  sent_again: (entry) => `sent the invite again to ${entry.email}`,
  feedback_status: (entry) => `marked “${entry.preview}” as ${STATUS_WORD[entry.status]}`,
  feedback_note: (entry) => `added a note to “${entry.preview}”`,
  changed_limit: (entry) => `changed the monthly limit to $${formatLimit(entry.usd)}`,
};

export function sentence(entry: TeamLogWrite): string {
  return (SENTENCE[entry.kind] as (value: TeamLogWrite) => string)(entry);
}

export function formatLimit(usd: number): string {
  return Number.isInteger(usd) ? String(usd) : usd.toFixed(2);
}

/** How a write is stored: the subject is the email or the feedback's start; the rest goes in detail. */
/** The row to write, with which database the change was made on. */
export function storedLog(write: TeamLogWrite, source: DataSource = "live"): { kind: TeamLogKind; subject: string; detail: Record<string, unknown> } {
  const line = storedLine(write);
  return { ...line, detail: { ...line.detail, source } };
}

function storedLine(write: TeamLogWrite): { kind: TeamLogKind; subject: string; detail: Record<string, unknown> } {
  switch (write.kind) {
    case "let_in":
    case "sent_again":
      return { kind: write.kind, subject: write.email, detail: write.emailed ? {} : { emailed: false } };
    case "took_back":
      return { kind: write.kind, subject: write.email, detail: {} };
    case "feedback_status":
      return { kind: write.kind, subject: write.preview, detail: { status: write.status } };
    case "feedback_note":
      return { kind: write.kind, subject: write.preview, detail: {} };
    case "changed_limit":
      return { kind: write.kind, subject: `$${formatLimit(write.usd)}`, detail: { usd: write.usd } };
  }
}

/** Reads a stored row back; a row this version doesn't understand is left out rather than shown wrong. */
export function logEntry(row: TeamLogRow): TeamLogEntry | null {
  const detail = row.detail ?? {};
  const base = {
    id: row.id, actorId: row.actor_id, actorName: row.actor_name?.trim() || "Teammate", at: row.created_at.toISOString(),
    source: isDataSource(detail.source) ? detail.source : "live" as DataSource,
  };
  switch (row.kind) {
    case "let_in":
    case "sent_again":
      return { ...base, kind: row.kind, email: row.subject, emailed: detail.emailed !== false };
    case "took_back":
      return { ...base, kind: row.kind, email: row.subject };
    case "feedback_status": {
      const status = detail.status;
      return status === "new" || status === "seen" || status === "done" ? { ...base, kind: row.kind, preview: row.subject, status } : null;
    }
    case "feedback_note":
      return { ...base, kind: row.kind, preview: row.subject };
    case "changed_limit":
      return typeof detail.usd === "number" ? { ...base, kind: row.kind, usd: detail.usd } : null;
    default:
      return null;
  }
}

/** The start of a piece of feedback, short enough to name it in a sentence. */
export function feedbackPreview(body: string, max = 40): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat.replace(/[.!?]+$/, "");
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?]+$/, "")}…`;
}
