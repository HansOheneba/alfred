import { readResendConfig, sendResendEmail, type EmailContent } from "@/lib/email/resend";
import { feedbackFixedMessage, feedbackSeenMessage, waitlistDeclinedMessage } from "@/lib/email/team-reply-templates";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { MARKS, type FeedbackMark } from "@/lib/backoffice/feedback";
import { SOURCES, type DataSource, type Source } from "@/lib/backoffice/sources";
import { feedbackPreview, storedLog, type TeamLogWrite } from "@/lib/backoffice/team-log";
import type { InviteKind } from "@/lib/email/invite-template";
import { emailInvite, MARK_INVITED } from "@/lib/waitlist/invite";
import { closeAccount } from "@/lib/accounts/close-account";
import { teamGate } from "@/lib/waitlist/team-gate";

/**
 * Every change the team makes in the back office goes through teamAction: it checks
 * the person is a signed-in team member, makes the change on the chosen database
 * (live or staging), then writes its lines to the live team log saying who did it
 * and where. Anyone else changes nothing.
 */

export type TeamResult<T> = { ok: true; value: T } | { ok: false; reason: "not_member" | "refused" | "failed"; text: string };

/** What a non-member gets, the same as a forwarded invite link: nothing to see. */
export const NOT_FOR_YOU = "This doesn’t work.";
export const TRY_AGAIN = "That didn’t go through. Try again in a minute.";
export const NO_STAGING = "Staging isn’t set up here.";

/** A change either happened (and is logged, one line or a few) or was refused with a reason the team can read. */
export type Change<T> = { value: T; log: TeamLogWrite | TeamLogWrite[] } | { refused: string };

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
    for (const write of [result.log].flat()) {
      const line = storedLog(write, source);
      await query(getDatabaseSettings(), INSERT_TEAM_LOG, [memberId, line.kind, line.subject, JSON.stringify(line.detail)]);
    }
    return { ok: true, value: result.value };
  } catch (error) {
    logError(event, error);
    return { ok: false, reason: "failed", text: TRY_AGAIN };
  }
}

/** Sends one email from Alfred; false when it couldn't be sent. Whatever the team did stands either way. */
async function sendEmail(event: string, to: string, content: () => Promise<EmailContent>): Promise<boolean> {
  const resend = readResendConfig();
  if (!resend) return false;
  const sent = await content()
    .then((message) => sendResendEmail(resend, { to, ...message }))
    .catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }));
  if (!sent.ok) logError(event, new Error(sent.message));
  return sent.ok;
}

/** Sends the "You're in" email, or the reminder; false when it couldn't be sent. The invite stands either way. */
async function sendInviteEmail(email: string, appUrl: string, kind: InviteKind = "invite"): Promise<boolean> {
  const resend = readResendConfig();
  if (!resend) return false;
  const sent = await emailInvite(resend, email, fetch, appUrl, kind).catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }));
  if (!sent.ok) logError("waitlist_invite_email", new Error(sent.message));
  return sent.ok;
}

/** Resend takes a couple of emails a second, so a run of them goes one at a time with a gap between. */
const pause = (ms: number) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
export const EMAIL_GAP_MS = 600;

async function eachPaced<T>(items: T[], gapMs: number, run: (item: T) => Promise<boolean>): Promise<T[]> {
  const failed: T[] = [];
  for (const [index, item] of items.entries()) {
    if (index) await pause(gapMs);
    if (!(await run(item))) failed.push(item);
  }
  return failed;
}

// --- Waitlist ---

/** An invited row, and whether the team invited them from Settings without them joining the waitlist. */
type StillInvited = { email: string; team_invited: boolean };

/** Marks the email invited; nothing comes back when it already was (or was declined), so the email goes once. */
export const LET_IN_BY_EMAIL = `update public.waitlist set invited_at = now()
  where email = $1 and invited_at is null and declined_at is null and account_created_at is null returning email`;
/** Everyone in the list still waiting; anyone already let in, declined or with an account is skipped. */
export const LET_IN_MANY = `update public.waitlist set invited_at = now()
  where email = any($1::text[]) and invited_at is null and declined_at is null and account_created_at is null returning email`;
/** Only an invite with no account yet can be taken back; after that, signing up fails at the database. */
export const TAKE_BACK = "update public.waitlist set invited_at = null where email = $1 and invited_at is not null and account_created_at is null returning email";
/**
 * Someone still invited with no account yet, and how they came in. Settings adds a new
 * row and invites it in one statement, so created_at = invited_at exactly (now() holds
 * for a whole statement); anyone who joined the waitlist was invited later than they joined.
 */
export const STILL_INVITED = `select email, created_at = invited_at as team_invited from public.waitlist
  where email = $1 and invited_at is not null and account_created_at is null`;

/**
 * From Settings: on the list or not, they're in at once, unless they already are. A new row
 * for an email that already has an account is marked joined as it's made, so it isn't returned.
 */
export const INVITE = `with saved as (
    insert into public.waitlist (email, invited_at) values ($1, now())
    on conflict (email) do update set invited_at = now(), declined_at = null
    where public.waitlist.invited_at is null and public.waitlist.account_created_at is null
    returning email, created_at = invited_at as team_invited, account_created_at
  ) select email, team_invited from saved where account_created_at is null`;

/** Declining someone waiting, or taking back an invite with no account yet and declining them. */
export const DECLINE = `update public.waitlist set declined_at = now(), invited_at = null
  where email = any($1::text[]) and declined_at is null and account_created_at is null returning email`;
/** Declined people whose email hasn't gone yet: on a retry, the ones a failure left behind. */
export const DECLINED_UNSENT = `select email from public.waitlist
  where email = any($1::text[]) and declined_at is not null and invited_at is null and account_created_at is null and declined_email_sent_at is null`;
/** Claims the declined email before it goes, so two presses never send it twice. */
export const CLAIM_DECLINED_EMAIL = `update public.waitlist set declined_email_sent_at = now()
  where email = $1 and declined_at is not null and declined_email_sent_at is null returning email`;
export const RELEASE_DECLINED_EMAIL = "update public.waitlist set declined_email_sent_at = null where email = $1";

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

/** "Let everyone in": the people the team saw waiting. Safe to press again: anyone already in is skipped. */
export const letInMany = (source: DataSource, emails: string[], gapMs = EMAIL_GAP_MS) =>
  teamAction<{ emails: string[]; unsent: string[] }>("team_let_in_many", source, async (_member, target) => {
    const invited = (await query<{ email: string }>(target.settings, LET_IN_MANY, [emails])).map((row) => row.email).sort();
    if (!invited.length) return { refused: "They’re already in." };
    const unsent = await eachPaced(invited, gapMs, (email) => sendInviteEmail(email, target.appUrl));
    return { value: { emails: invited, unsent }, log: { kind: "let_in_many", emails: invited, unsent } };
  });

/** Settings' Invite someone: lets them in at once and sends the invite email. */
export const invite = (source: DataSource, email: string) => teamAction<LetIn>("team_invite", source, async (_member, target) => {
  const row = (await query<StillInvited>(target.settings, INVITE, [email]))[0];
  if (!row) return { refused: "They’re already in." };
  const invited = row.email;
  // Someone already on the waitlist is told they're off it; anyone else, that they're invited to try Alfred.
  const emailed = await sendInviteEmail(invited, target.appUrl, row.team_invited ? "team" : "invite");
  return { value: { email: invited, emailed }, log: { kind: "invited", email: invited, emailed } };
});

/**
 * Declines everyone given who is still waiting or invited without an account, and sends each
 * the Declined email once. A retry sends only the emails a failure left unsent.
 */
async function decline(target: Source, emails: string[], gapMs: number): Promise<{ declined: string[]; unsent: string[] } | null> {
  const declined = (await query<{ email: string }>(target.settings, DECLINE, [emails])).map((row) => row.email).sort();
  const owed = (await query<{ email: string }>(target.settings, DECLINED_UNSENT, [emails])).map((row) => row.email).sort();
  if (!declined.length && !owed.length) return null;
  const unsent = await eachPaced(owed, gapMs, async (email) => {
    if (!(await query(target.settings, CLAIM_DECLINED_EMAIL, [email])).length) return true;
    const sent = await sendEmail("waitlist_declined_email", email, waitlistDeclinedMessage);
    if (!sent) await query(target.settings, RELEASE_DECLINED_EMAIL, [email]);
    return sent;
  });
  return { declined: declined.length ? declined : owed, unsent };
}

export const declineOne = (source: DataSource, email: string) => teamAction<null>("team_decline", source, async (_member, target) => {
  const result = await decline(target, [email], 0);
  return result ? { value: null, log: { kind: "declined", email, emailed: !result.unsent.length } } : { refused: "They’re already declined." };
});

/** "Decline everyone": the people the team saw waiting. */
export const declineMany = (source: DataSource, emails: string[], gapMs = EMAIL_GAP_MS) =>
  teamAction<{ emails: string[]; unsent: string[] }>("team_decline_many", source, async (_member, target) => {
    const result = await decline(target, emails, gapMs);
    if (!result) return { refused: "They’re already declined." };
    return { value: { emails: result.declined, unsent: result.unsent }, log: { kind: "declined_many", emails: result.declined, unsent: result.unsent } };
  });

export const takeBack = (source: DataSource, email: string) => teamAction<null>("team_take_back", source, async (_member, { settings }) => {
  const taken = (await query<{ email: string }>(settings, TAKE_BACK, [email]))[0]?.email;
  return taken ? { value: null, log: { kind: "took_back", email: taken } } : { refused: "They already have an account." };
});

export const sendAgain = (source: DataSource, email: string) => teamAction<LetIn>("team_send_again", source, async (_member, { settings, appUrl }) => {
  const row = (await query<StillInvited>(settings, STILL_INVITED, [email]))[0];
  if (!row) return { refused: "They already have an account." };
  const invited = row.email;
  const emailed = await sendInviteEmail(invited, appUrl, row.team_invited ? "team" : "invite");
  return { value: { email: invited, emailed }, log: { kind: "sent_again", email: invited, emailed } };
});

/** Reminds someone let in, with no account yet, that their account is ready. */
export const remind = (source: DataSource, email: string) => teamAction<LetIn>("team_remind", source, async (_member, { settings, appUrl }) => {
  const row = (await query<StillInvited>(settings, STILL_INVITED, [email]))[0];
  if (!row) return { refused: "They already have an account." };
  const invited = row.email;
  const emailed = await sendInviteEmail(invited, appUrl, row.team_invited ? "team" : "reminder");
  return { value: { email: invited, emailed }, log: { kind: "reminded", email: invited, emailed } };
});

/** The account behind an email, and whether it belongs to someone on the team. */
export const ACCOUNT_BY_EMAIL = `select u.id::text as id, exists (select 1 from public.team_members t where t.profile_id = u.id) as team
  from auth.users u where lower(u.email) = $1`;

/** Deletes someone's account for good, the same as Close account in their Settings. Never a teammate's. */
export const deleteAccount = (source: DataSource, email: string) => teamAction<null>("team_delete_account", source, async (_member, target) => {
  const found = await someoneElse(target, email, "deleted");
  if ("refused" in found) return found;
  const bucket = target.storage();
  await closeAccount(target.settings, found.id, bucket ? async (paths) => {
    const { error } = await bucket.remove(paths);
    if (error) throw error;
  } : null);
  return { value: null, log: { kind: "deleted_account", email } };
});

/**
 * Suspends someone: they can't sign in for a hundred years, and every session they have ends,
 * so they're signed out everywhere. Their data stays. Supabase Auth reads banned_until on each sign-in and refresh.
 */
export const SUSPEND = `with person as (
    update auth.users set banned_until = now() + interval '100 years' where id = $1::uuid returning id
  ), ended as (
    delete from auth.sessions s using person where s.user_id = person.id returning s.id
  ) select (select count(*) from person)::int as suspended`;
export const UNSUSPEND = "update auth.users set banned_until = null where id = $1::uuid returning id";

async function someoneElse(target: Source, email: string, verb: string): Promise<{ id: string } | { refused: string }> {
  const found = (await query<{ id: string; team: boolean }>(target.settings, ACCOUNT_BY_EMAIL, [email]))[0];
  if (!found) return { refused: "There’s no account with that email." };
  if (found.team) return { refused: `That’s a teammate’s account. It can’t be ${verb} here.` };
  return found;
}

/** Suspend account: signed out everywhere and can't sign back in until turned back on. Never a teammate's. */
export const suspendAccount = (source: DataSource, email: string) => teamAction<null>("team_suspend_account", source, async (_member, target) => {
  const found = await someoneElse(target, email, "suspended");
  if ("refused" in found) return found;
  await query(target.settings, SUSPEND, [found.id]);
  return { value: null, log: { kind: "suspended_account", email } };
});

/** Turn back on: they can sign in again, with everything as they left it. */
export const unsuspendAccount = (source: DataSource, email: string) => teamAction<null>("team_unsuspend_account", source, async (_member, target) => {
  const found = await someoneElse(target, email, "changed");
  if ("refused" in found) return found;
  await query(target.settings, UNSUSPEND, [found.id]);
  return { value: null, log: { kind: "unsuspended_account", email } };
});

// --- Feedback ---

/** Moves feedback on: seen only from new, fixed (stored as done) from new or seen. */
export const MARK_FEEDBACK = `update public.feedback set status = $2, status_changed_at = now()
  where id = $1::uuid and status = any($3::text[]) returning body`;
/**
 * Claims the email for this mark before it goes, so it is sent at most once. Only while the feedback
 * is still at that mark: marking fixed straight from new never sends the Seen email.
 */
const claimEmail = (column: "seen_email_sent_at" | "fixed_email_sent_at", status: FeedbackMark) => `with claimed as (
    update public.feedback set ${column} = now()
    where id = $1::uuid and status = '${status}' and ${column} is null
    returning owner_id, body
  ) select c.body, u.email, p.preferred_name as name
  from claimed c left join auth.users u on u.id = c.owner_id left join public.profiles p on p.id = c.owner_id`;
export const CLAIM_FEEDBACK_EMAIL: Record<FeedbackMark, string> = {
  seen: claimEmail("seen_email_sent_at", "seen"),
  done: claimEmail("fixed_email_sent_at", "done"),
};
export const RELEASE_FEEDBACK_EMAIL: Record<FeedbackMark, string> = {
  seen: "update public.feedback set seen_email_sent_at = null where id = $1::uuid",
  done: "update public.feedback set fixed_email_sent_at = null where id = $1::uuid",
};
export const ADD_FEEDBACK_NOTE = `with note as (
    insert into public.feedback_notes (feedback_id, author_id, body)
    select id, $2::uuid, $3 from public.feedback where id = $1::uuid
    returning feedback_id
  ) select f.body from public.feedback f join note on note.feedback_id = f.id`;

/** Mark as seen or Mark as fixed: the status moves, and the person who sent it is emailed once. */
export const markFeedback = (source: DataSource, id: string, mark: FeedbackMark) => teamAction<null>("team_feedback_mark", source, async (_member, target) => {
  const body = (await query<{ body: string }>(target.settings, MARK_FEEDBACK, [id, mark, MARKS[mark]]))[0]?.body;
  const log: TeamLogWrite[] = body === undefined ? [] : [{ kind: "feedback_status", preview: feedbackPreview(body), status: mark }];
  // Claimed even when the status was already moved, so a retry after a failed send still emails them once.
  const claimed = (await query<{ body: string; email: string | null; name: string | null }>(target.settings, CLAIM_FEEDBACK_EMAIL[mark], [id]))[0];
  if (claimed) {
    const sent = claimed.email
      ? await sendEmail(`feedback_${mark}_email`, claimed.email, () => (mark === "seen" ? feedbackSeenMessage(claimed.body) : feedbackFixedMessage(claimed.body, target.appUrl)))
      : false;
    if (sent) log.push({ kind: "feedback_emailed", name: claimed.name?.trim() || claimed.email!, status: mark });
    else await query(target.settings, RELEASE_FEEDBACK_EMAIL[mark], [id]);
  }
  return log.length ? { value: null, log } : { refused: "That’s already its status." };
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
