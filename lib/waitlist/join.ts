/**
 * The closed-beta waitlist on the website. Someone leaves an email, and it is
 * saved once; joining again with the same email says they're already on it.
 */

export type WaitlistResult = { status: "joined"; token: string } | { status: "already" };

/** Saves the email and returns its invite token when it is new, null when it was already there. */
export type SaveWaitlistEmail = (email: string) => Promise<string | null>;

// A name, an @, and a domain with a dot in it, with no spaces anywhere.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

export const WAITLIST_EMAIL_ERROR = "Enter a full email address, like sam@gmail.com";

/** The email to store, or null when it isn't a full address. */
export function normaliseWaitlistEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 320 || !EMAIL.test(email)) return null;
  return email;
}

export async function joinWaitlist(email: string, save: SaveWaitlistEmail): Promise<WaitlistResult> {
  const token = await save(email);
  return token ? { status: "joined", token } : { status: "already" };
}

/** The insert used in production: a new row comes back, a repeat email returns nothing. */
export const INSERT_WAITLIST_EMAIL = `insert into public.waitlist (email) values ($1)
  on conflict (email) do nothing
  returning invite_token`;
