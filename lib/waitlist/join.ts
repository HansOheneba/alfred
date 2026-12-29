
export type WaitlistResult = { status: "joined"; token: string } | { status: "already" };

export type SaveWaitlistEmail = (email: string) => Promise<string | null>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

export const WAITLIST_EMAIL_ERROR = "Enter a full email address, like sam@gmail.com";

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

export const INSERT_WAITLIST_EMAIL = `insert into public.waitlist (email) values ($1)
  on conflict (email) do nothing
  returning invite_token`;
