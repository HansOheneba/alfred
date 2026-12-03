import { readResendConfig } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import type { FeedbackStatus } from "@/lib/backoffice/feedback";
import { SOURCES, type DataSource, type Source } from "@/lib/backoffice/sources";
import { feedbackPreview, storedLog, type TeamLogWrite } from "@/lib/backoffice/team-log";
import { emailInvite, MARK_INVITED } from "@/lib/waitlist/invite";
import { teamGate } from "@/lib/waitlist/team-gate";

/**
 * Every change the team makes in the back office goes through teamAction: it checks
 * the person is a signed-in team member, makes the change on the chosen database
 * (live or staging), then writes one line to the live team log saying who did it
 * and where. Anyone else changes nothing.
 */

export type TeamResult<T> = { ok: true; value: T } | { ok: false; reason: "not_member" | "refused" | "failed"; text: string };

/** What a non-member gets, the same as a forwarded invite link: nothing to see. */
export const NOT_FOR_YOU = "This doesn’t work.";
export const TRY_AGAIN = "That didn’t go through. Try again in a minute.";
export const NO_STAGING = "Staging isn’t set up here.";

/** A change either happened (and is logged) or was refused with a reason the team can read. */
export type Change<T> = { value: T; log: TeamLogWrite } | { refused: string };

export const INSERT_TEAM_LOG = "insert into public.team_log (actor_id, kind, subject, detail) values ($1::uuid, $2, $3, $4::jsonb)";

export async function teamAction<T>(event: string, source: DataSource, change: (memberId: string, source: Source) => Promise<Change<T>>): Promise<TeamResult<T>> {
  let memberId: string;
  try {
    const access = await teamGate();
    if (access.kind !== "member") return { ok: false, reason: "not_member", text: NOT_FOR_YOU };
    memberId = access.memberId;
  } catch (error) {
    logError(`${event}_gate`, error);
    return { ok: false, reason: "failed", text: TRY_AGAIN };
  }
  try {
    const target = SOURCES[source]();
    if (!target) return { ok: false, reason: "failed", text: NO_STAGING };
    const result = await change(memberId, target);
    if ("refused" in result) return { ok: false, reason: "refused", text: result.refused };
    const line = storedLog(result.log, source);
    await query(getDatabaseSettings(), INSERT_TEAM_LOG, [memberId, line.kind, line.subject, JSON.stringify(line.detail)]);
    return { ok: true, value: result.value };
  } catch (error) {
    logError(event, error);
    return { ok: false, reason: "failed", text: TRY_AGAIN };
  }
}

/** Sends the "You're in" email; false when it couldn't be sent. The invite stands either way. */
async function sendInviteEmail(email: string, appUrl: string): Promise<boolean> {
  const resend = readResendConfig();
  if (!resend) return false;
  const sent = await emailInvite(resend, email, fetch, appUrl).catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }));
  if (!sent.ok) logError("waitlist_invite_email", new Error(sent.message));
  return sent.ok;
}

// --- Waitlist ---

/** Marks the email invited; nothing comes back when it already was, so the email goes once. */
export const LET_IN_BY_EMAIL = "update public.waitlist set invited_at = now() where email = $1 and invited_at is null returning email";
/** Only an invite with no account yet can be taken back; after that, signing up fails at the database. */
export const TAKE_BACK = "update public.waitlist set invited_at = null where email = $1 and invited_at is not null and account_created_at is null returning email";
export const STILL_INVITED = "select email from public.waitlist where email = $1 and invited_at is not null and account_created_at is null";

export type LetIn = { email: string; emailed: boolean };

async function letIn(source: Source, sql: string, key: string): Promise<Change<LetIn>> {
  const email = (await query<{ email: string }>(source.settings, sql, [key]))[0]?.email;
  if (!email) return { refused: "They’re already in." };
  const emailed = await sendInviteEmail(email, source.appUrl);
  return { value: { email, emailed }, log: { kind: "let_in", email, emailed } };
}

export const letInByEmail = (source: DataSource, email: string) => teamAction("team_let_in", source, (_member, target) => letIn(target, LET_IN_BY_EMAIL, email));
/** The invite link from the team's waitlist alert: always this deployment's own database. */
export const letInByToken = (token: string) => teamAction("waitlist_invite", "live", (_member, target) => letIn(target, MARK_INVITED, token));

export const takeBack = (source: DataSource, email: string) => teamAction<null>("team_take_back", source, async (_member, { settings }) => {
  const taken = (await query<{ email: string }>(settings, TAKE_BACK, [email]))[0]?.email;
  return taken ? { value: null, log: { kind: "took_back", email: taken } } : { refused: "They already have an account." };
});

export const sendAgain = (source: DataSource, email: string) => teamAction<LetIn>("team_send_again", source, async (_member, { settings, appUrl }) => {
  const invited = (await query<{ email: string }>(settings, STILL_INVITED, [email]))[0]?.email;
  if (!invited) return { refused: "They already have an account." };
  const emailed = await sendInviteEmail(invited, appUrl);
  return { value: { email: invited, emailed }, log: { kind: "sent_again", email: invited, emailed } };
});

// --- Feedback ---

export const SET_FEEDBACK_STATUS = `update public.feedback set status = $2, status_changed_at = now()
  where id = $1::uuid and status <> $2 returning body`;
export const ADD_FEEDBACK_NOTE = `with note as (
    insert into public.feedback_notes (feedback_id, author_id, body)
    select id, $2::uuid, $3 from public.feedback where id = $1::uuid
    returning feedback_id
  ) select f.body from public.feedback f join note on note.feedback_id = f.id`;

export const setFeedbackStatus = (source: DataSource, id: string, status: FeedbackStatus) => teamAction<null>("team_feedback_status", source, async (_member, { settings }) => {
  const body = (await query<{ body: string }>(settings, SET_FEEDBACK_STATUS, [id, status]))[0]?.body;
  return body === undefined ? { refused: "That’s already its status." } : { value: null, log: { kind: "feedback_status", preview: feedbackPreview(body), status } };
});

export const addFeedbackNote = (source: DataSource, id: string, note: string) => teamAction<null>("team_feedback_note", source, async (member, { settings }) => {
  const body = (await query<{ body: string }>(settings, ADD_FEEDBACK_NOTE, [id, member, note]))[0]?.body;
  return body === undefined ? { refused: "That feedback is gone." } : { value: null, log: { kind: "feedback_note", preview: feedbackPreview(body) } };
});

// --- Model spend ---

export const SET_MONTHLY_LIMIT = `update public.team_settings set monthly_model_limit_usd = $1
  where id and monthly_model_limit_usd <> $1 returning monthly_model_limit_usd::float8 as usd`;

export const setMonthlyLimit = (source: DataSource, usd: number) => teamAction<null>("team_change_limit", source, async (_member, { settings }) => {
  const saved = (await query<{ usd: number }>(settings, SET_MONTHLY_LIMIT, [usd]))[0]?.usd;
  return saved === undefined ? { refused: "That’s already the limit." } : { value: null, log: { kind: "changed_limit", usd: saved } };
});
