import { isDataSource, type DataSource } from "@/lib/backoffice/source";
import { AUDIENCES, CHANNELS, type Audience, type Channel } from "@/lib/backoffice/audience";
import { STATUS_LABEL, type FeedbackStatus } from "@/lib/backoffice/feedback";

/** Who on the team did what, one row per change. */
export type TeamLogKind =
  | "let_in" | "took_back" | "sent_again" | "feedback_status" | "feedback_note" | "changed_limit"
  | "let_in_many" | "declined" | "declined_many" | "invited" | "feedback_emailed" | "reminded" | "deleted_account" | "announced";

/** What a team action writes to the log. */
export type TeamLogWrite =
  | { kind: "let_in"; email: string; emailed: boolean }
  | { kind: "sent_again"; email: string; emailed: boolean }
  /** Reminded that their account is ready. */
  | { kind: "reminded"; email: string; emailed: boolean }
  | { kind: "took_back"; email: string }
  | { kind: "deleted_account"; email: string }
  | { kind: "feedback_status"; preview: string; status: FeedbackStatus }
  | { kind: "feedback_note"; preview: string }
  | { kind: "changed_limit"; usd: number }
  /** Everyone waiting let in at once; unsent are the ones whose invite email didn't go. */
  | { kind: "let_in_many"; emails: string[]; unsent: string[] }
  | { kind: "declined"; email: string; emailed: boolean }
  | { kind: "declined_many"; emails: string[]; unsent: string[] }
  /** Invited from Settings. */
  | { kind: "invited"; email: string; emailed: boolean }
  /** The person who sent the feedback was emailed that it was seen or fixed. */
  | { kind: "feedback_emailed"; name: string; status: "seen" | "done" }
  /** An announcement sent from the back office; emails are the people chosen, delivered the devices the push service took. */
  | { kind: "announced"; post?: "announcement" | "whats_new"; title: string; audience: Audience; channel: Channel; emails: string[]; delivered: number; emailed: number };

const ANNOUNCED_TO: Record<Exclude<Audience, "person">, string> = { everyone: "everyone", iphone: "iPhones", android: "Android phones" };

export type TeamLogEntry = TeamLogWrite & { id: string; actorId: string; actorName: string; at: string; source: DataSource };

export type TeamLogRow = { id: string; actor_id: string; actor_name: string | null; kind: TeamLogKind; subject: string; detail: Record<string, unknown> | null; created_at: Date };

const people = (count: number) => (count === 1 ? "1 person" : `${count.toLocaleString("en-GB")} people`);

/** The sentence after the person's name, for each kind of change. */
export const SENTENCE: { [K in TeamLogKind]: (entry: Extract<TeamLogWrite, { kind: K }>) => string } = {
  let_in: (entry) => `let in ${entry.email}`,
  took_back: (entry) => `took back the invite for ${entry.email}`,
  deleted_account: (entry) => `deleted the account for ${entry.email}`,
  sent_again: (entry) => `sent the invite again to ${entry.email}`,
  reminded: (entry) => `reminded ${entry.email} that their account is ready`,
  feedback_status: (entry) => `marked “${entry.preview}” as ${STATUS_LABEL[entry.status]}`,
  feedback_note: (entry) => `added a note to “${entry.preview}”`,
  changed_limit: (entry) => `changed the monthly limit to $${formatLimit(entry.usd)}`,
  let_in_many: (entry) => `let ${people(entry.emails.length)} in`,
  declined: (entry) => `declined ${entry.email}`,
  declined_many: (entry) => `declined ${people(entry.emails.length)}`,
  invited: (entry) => `sent an invite to ${entry.email}`,
  feedback_emailed: (entry) => `emailed ${entry.name} that their report was ${entry.status === "seen" ? "seen" : "fixed"}`,
  announced: (entry) => {
    const to = entry.audience !== "person" ? ANNOUNCED_TO[entry.audience] : entry.emails.length === 1 ? entry.emails[0] : people(entry.emails.length);
    const what = entry.post === "whats_new" ? `What’s new “${entry.title}”` : `“${entry.title}”`;
    return entry.channel === "email" ? `emailed ${what} to ${to}` : `sent ${what} to ${to}${entry.channel === "both" ? ", in app and by email" : ""}`;
  },
};

export function sentence(entry: TeamLogWrite): string {
  return (SENTENCE[entry.kind] as (value: TeamLogWrite) => string)(entry);
}

export function formatLimit(usd: number): string {
  return Number.isInteger(usd) ? String(usd) : usd.toFixed(2);
}

/** The row to write, with which database the change was made on. */
export function storedLog(write: TeamLogWrite, source: DataSource = "live"): { kind: TeamLogKind; subject: string; detail: Record<string, unknown> } {
  const line = storedLine(write);
  return { ...line, detail: { ...line.detail, source } };
}

/** How a write is stored: the subject is the email, the feedback's start or the person; the rest goes in detail. */
function storedLine(write: TeamLogWrite): { kind: TeamLogKind; subject: string; detail: Record<string, unknown> } {
  switch (write.kind) {
    case "let_in":
    case "sent_again":
    case "reminded":
    case "invited":
    case "declined":
      return { kind: write.kind, subject: write.email, detail: write.emailed ? {} : { emailed: false } };
    case "took_back":
    case "deleted_account":
      return { kind: write.kind, subject: write.email, detail: {} };
    case "let_in_many":
    case "declined_many":
      return { kind: write.kind, subject: people(write.emails.length), detail: { emails: write.emails, unsent: write.unsent } };
    case "feedback_status":
      return { kind: write.kind, subject: write.preview, detail: { status: write.status } };
    case "feedback_note":
      return { kind: write.kind, subject: write.preview, detail: {} };
    case "feedback_emailed":
      return { kind: write.kind, subject: write.name, detail: { status: write.status } };
    case "changed_limit":
      return { kind: write.kind, subject: `$${formatLimit(write.usd)}`, detail: { usd: write.usd } };
    case "announced":
      return { kind: write.kind, subject: write.title, detail: { ...(write.post === "whats_new" ? { post: "whats_new" } : {}), audience: write.audience, channel: write.channel, delivered: write.delivered, emailed: write.emailed, ...(write.emails.length ? { emails: write.emails } : {}) } };
  }
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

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
    case "reminded":
    case "invited":
    case "declined":
      return { ...base, kind: row.kind, email: row.subject, emailed: detail.emailed !== false };
    case "took_back":
    case "deleted_account":
      return { ...base, kind: row.kind, email: row.subject };
    case "let_in_many":
    case "declined_many":
      return isStrings(detail.emails) && isStrings(detail.unsent) ? { ...base, kind: row.kind, emails: detail.emails, unsent: detail.unsent } : null;
    case "feedback_status": {
      const status = detail.status;
      return status === "new" || status === "seen" || status === "done" ? { ...base, kind: row.kind, preview: row.subject, status } : null;
    }
    case "feedback_note":
      return { ...base, kind: row.kind, preview: row.subject };
    case "feedback_emailed":
      return detail.status === "seen" || detail.status === "done" ? { ...base, kind: row.kind, name: row.subject, status: detail.status } : null;
    case "changed_limit":
      return typeof detail.usd === "number" ? { ...base, kind: row.kind, usd: detail.usd } : null;
    case "announced":
      return typeof detail.audience === "string" && (AUDIENCES as readonly string[]).includes(detail.audience) && typeof detail.delivered === "number"
        ? { ...base, kind: row.kind, ...(detail.post === "whats_new" ? { post: "whats_new" as const } : {}), title: row.subject, audience: detail.audience as Audience, channel: typeof detail.channel === "string" && (CHANNELS as readonly string[]).includes(detail.channel) ? detail.channel as Channel : "app", emailed: typeof detail.emailed === "number" ? detail.emailed : 0, emails: isStrings(detail.emails) ? detail.emails : typeof detail.email === "string" ? [detail.email] : [], delivered: detail.delivered }
        : null;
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
