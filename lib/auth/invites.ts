/**
 * Who may create an Alfred account. Sign-up is invite-only: the team lets an
 * email in from the waitlist (its row gets invited_at), and that email may
 * then create an account. The list lives in the database, so letting someone
 * in works straight away, with no redeploy. People who already have an
 * account can always sign in.
 */
export type Invite = { email: string };

export const NOT_INVITED = "Alfred is invite-only for now. Ask the person who invited you to add this email.";

/** Checks the waitlist for an email the team let in. */
export type WaitlistInviteLookup = (email: string) => Promise<boolean>;

/** The invite for this email, or null when the team hasn't let it in. */
export async function findInvite(email: string | null | undefined, invitedFromWaitlist: WaitlistInviteLookup): Promise<Invite | null> {
  const clean = email?.trim().toLowerCase();
  if (!clean) return null;
  return (await invitedFromWaitlist(clean)) ? { email: clean } : null;
}
