export type Invite = { email: string };

export const NOT_INVITED = "Alfred is invite-only for now. Ask the person who invited you to add this email.";

export type WaitlistInviteLookup = (email: string) => Promise<boolean>;

export async function findInvite(email: string | null | undefined, invitedFromWaitlist: WaitlistInviteLookup): Promise<Invite | null> {
  const clean = email?.trim().toLowerCase();
  if (!clean) return null;
  return (await invitedFromWaitlist(clean)) ? { email: clean } : null;
}
