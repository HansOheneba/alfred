import { buildWaitlistAlert, type WaitingPerson } from "@/lib/email/waitlist-alert-template";
import { sendResendEmail, type ResendConfig } from "@/lib/email/resend";
import { inviteLink } from "@/lib/waitlist/invite";

/**
 * When someone new joins the waitlist, the team gets an email, sent to the
 * same addresses as feedback (FEEDBACK_EMAIL_TO). It lists everyone still
 * waiting, each with their own Let them in, so the team picks who to invite.
 * Replying goes to the person who joined.
 */

export type WaitlistJoin = { email: string; token: string; joinedAt: Date };

/** The people still waiting, newest first, with how many there are in all. */
export const WAITING_LIST = `select email, invite_token, created_at, count(*) over ()::int as total
  from public.waitlist where invited_at is null
  order by created_at desc limit 50`;

export type WaitingRow = { email: string; invite_token: string; created_at: string | Date; total: number };

export function waitingFromRows(rows: WaitingRow[] | null): { waiting: WaitingPerson[] | null; total: number | null } {
  if (!rows) return { waiting: null, total: null };
  return {
    waiting: rows.map((row) => ({ email: row.email, inviteUrl: inviteLink(row.invite_token), joinedAt: new Date(row.created_at) })),
    total: rows[0]?.total ?? 0,
  };
}

/** Sends the alert; a failure is reported back, never thrown, because the email is already saved. */
export async function emailWaitlistJoin(config: ResendConfig, to: string[], join: WaitlistJoin, rows: WaitingRow[] | null, fetchImpl: typeof fetch = fetch) {
  const joined: WaitingPerson = { email: join.email, inviteUrl: inviteLink(join.token), joinedAt: join.joinedAt };
  const message = await buildWaitlistAlert({ joined, ...waitingFromRows(rows) });
  return sendResendEmail(config, { to, replyTo: join.email, ...message }, fetchImpl);
}
