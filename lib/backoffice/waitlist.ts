/** Where an email on the waitlist is: still waiting, let in, or with an account. */
export type WaitlistEntry =
  | { state: "waiting"; email: string; joinedListAt: string }
  | { state: "invited"; email: string; invitedAt: string }
  | { state: "joined"; email: string; invitedAt: string; accountCreatedAt: string };

export type WaitlistRow = { email: string; created_at: Date; invited_at: Date | null; account_created_at: Date | null };

export const WAITLIST_ROWS = "select email, created_at, invited_at, account_created_at from public.waitlist order by coalesce(account_created_at, invited_at, created_at) desc, email";

/** The one place a waitlist row becomes a state. An account made without an invite counts as let in when it was made. */
export function waitlistEntry(row: WaitlistRow): WaitlistEntry {
  if (row.account_created_at) {
    return { state: "joined", email: row.email, invitedAt: (row.invited_at ?? row.account_created_at).toISOString(), accountCreatedAt: row.account_created_at.toISOString() };
  }
  if (row.invited_at) return { state: "invited", email: row.email, invitedAt: row.invited_at.toISOString() };
  return { state: "waiting", email: row.email, joinedListAt: row.created_at.toISOString() };
}
