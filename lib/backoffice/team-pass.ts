import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { EMAIL_OTP_EXPIRY_SECONDS } from "@/lib/auth/email-otp";
import type { SupabaseSettings } from "@/lib/config";
import { buildOtpMessage } from "@/lib/email/otp-template";
import { sendResendEmail, type ResendConfig } from "@/lib/email/resend";
import { query } from "@/lib/supabase/connection";

/**
 * The back office's own sign-in, apart from Alfred accounts. A team member asks for a
 * code by email, types it in, and that device gets a pass that lasts months. Only the
 * team's own emails get a code, and only hashes of codes and passes are stored.
 */

export const TEAM_PASS_COOKIE = "alfred_team_pass";
export const TEAM_PASS_DAYS = 180;
/** Wrong codes allowed before that code stops working. */
export const CODE_TRIES = 5;
/** A new code isn't sent sooner than this after the last one. */
export const CODE_GAP_SECONDS = 30;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const MEMBER_BY_EMAIL = `select m.profile_id::text as id from public.team_members m join auth.users u on u.id = m.profile_id where lower(u.email) = $1`;

export const cleanEmail = (email: string) => email.trim().toLowerCase();

/**
 * Emails a code when the email belongs to a team member. Says nothing either way, so the
 * screen can't be used to find out who is on the team.
 */
export async function sendTeamCode(settings: SupabaseSettings, resend: ResendConfig, rawEmail: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const email = cleanEmail(rawEmail);
  const member = (await query<{ id: string }>(settings, MEMBER_BY_EMAIL, [email]))[0];
  if (!member) return;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const saved = await query<{ id: string }>(settings, `
    insert into public.team_sign_in_codes (profile_id, code_hash, expires_at)
    values ($1::uuid, $2, now() + make_interval(secs => $3))
    on conflict (profile_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = now()
      where public.team_sign_in_codes.sent_at < now() - make_interval(secs => $4)
    returning profile_id::text as id`, [member.id, hash(code), EMAIL_OTP_EXPIRY_SECONDS, CODE_GAP_SECONDS]);
  if (!saved[0]) return;
  const sent = await sendResendEmail(resend, { to: email, ...await buildOtpMessage(code) }, fetchImpl);
  if (!sent.ok) throw new Error(sent.message);
}

/** Checks a code; when it's right, the code is used up and a new pass comes back (shown once, never stored). */
export async function redeemTeamCode(settings: SupabaseSettings, rawEmail: string, rawCode: string): Promise<{ pass: string } | null> {
  const email = cleanEmail(rawEmail);
  const code = rawCode.replace(/\D/g, "");
  const row = (await query<{ id: string; code_hash: string; attempts: number }>(settings, `
    select c.profile_id::text as id, c.code_hash, c.attempts from public.team_sign_in_codes c
    join auth.users u on u.id = c.profile_id
    where lower(u.email) = $1 and c.expires_at > now()`, [email]))[0];
  if (!row || row.attempts >= CODE_TRIES) return null;
  if (!sameHash(hash(code), row.code_hash)) {
    await query(settings, "update public.team_sign_in_codes set attempts = attempts + 1 where profile_id = $1::uuid", [row.id]);
    return null;
  }
  // Used once: deleting it is what makes it count, so two tries at once can't both win.
  const used = await query<{ id: string }>(settings, "delete from public.team_sign_in_codes where profile_id = $1::uuid and code_hash = $2 returning profile_id::text as id", [row.id, row.code_hash]);
  if (!used[0]) return null;
  const pass = randomBytes(32).toString("base64url");
  await query(settings, "insert into public.team_passes (token_hash, profile_id, expires_at) values ($1, $2::uuid, now() + make_interval(days => $3))", [hash(pass), row.id, TEAM_PASS_DAYS]);
  return { pass };
}

/** The team member a pass belongs to, while it's unexpired, not cut off, and they're still on the team. */
export async function passHolder(settings: SupabaseSettings, pass: string | undefined): Promise<string | null> {
  if (!pass || pass.length > 100) return null;
  const row = (await query<{ id: string }>(settings, `
    select p.profile_id::text as id from public.team_passes p
    join public.team_members m on m.profile_id = p.profile_id
    where p.token_hash = $1 and p.revoked_at is null and p.expires_at > now()`, [hash(pass)]))[0];
  return row?.id ?? null;
}
