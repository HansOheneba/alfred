/** Where an email on the waitlist is: still waiting, let in, with an account, or declined. */
export type WaitlistEntry =
  | { state: "waiting"; email: string; joinedListAt: string }
  | { state: "invited"; email: string; invitedAt: string; /** The last invite email to them didn't send. */ unsent: boolean }
  | { state: "joined"; email: string; invitedAt: string; accountCreatedAt: string }
  | { state: "declined"; email: string; declinedAt: string; emailed: boolean };

export type WaitlistRow = {
  email: string; created_at: Date; invited_at: Date | null; account_created_at: Date | null;
  declined_at: Date | null; declined_email_sent_at: Date | null; unsent: boolean;
};

/** Each row, and whether the team's last invite email to it failed to send (alone, or in a "let everyone in"). */
export const WAITLIST_ROWS = `select w.email, w.created_at, w.invited_at, w.account_created_at, w.declined_at, w.declined_email_sent_at,
    coalesce((select case when l.kind = 'let_in_many' then coalesce(l.detail -> 'unsent' ? w.email, false) else l.detail ->> 'emailed' = 'false' end
      from public.team_log l
      where (l.kind in ('let_in', 'sent_again', 'reminded', 'invited') and l.subject = w.email) or (l.kind = 'let_in_many' and l.detail -> 'emails' ? w.email)
      order by l.created_at desc limit 1), false) as unsent
  from public.waitlist w
  order by coalesce(w.account_created_at, w.invited_at, w.declined_at, w.created_at) desc, w.email`;

/** The one place a waitlist row becomes a state. An account made without an invite counts as let in when it was made. */
export function waitlistEntry(row: WaitlistRow): WaitlistEntry {
  if (row.account_created_at) {
    return { state: "joined", email: row.email, invitedAt: (row.invited_at ?? row.account_created_at).toISOString(), accountCreatedAt: row.account_created_at.toISOString() };
  }
  if (row.invited_at) return { state: "invited", email: row.email, invitedAt: row.invited_at.toISOString(), unsent: row.unsent };
  if (row.declined_at) return { state: "declined", email: row.email, declinedAt: row.declined_at.toISOString(), emailed: Boolean(row.declined_email_sent_at) };
  return { state: "waiting", email: row.email, joinedListAt: row.created_at.toISOString() };
}
