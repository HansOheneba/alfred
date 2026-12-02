import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import type { SupabaseSettings } from "@/lib/config";
import type { EmailContent } from "@/lib/email/resend";
import { query } from "@/lib/supabase/connection";

/**
 * Changing the sign-in email takes two codes. The first goes to the current
 * inbox and proves the owner is asking, not someone holding a borrowed or
 * left-open session. Only then does the second code go to the new address.
 */

export const CURRENT_CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_TRIES = 5;

const hashCode = (ownerId: string, code: string) => createHash("sha256").update(`${ownerId}:${code}`).digest("hex");

/** Saves a fresh code for the current inbox, replacing any earlier request; returns the code to email. */
export async function startEmailChange(settings: SupabaseSettings, ownerId: string, newEmail: string, now = Date.now()): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await query(
    settings,
    `insert into public.email_change_requests (owner_id, new_email, code_hash, attempts, expires_at)
     values ($1::uuid, $2, $3, 0, to_timestamp($4::double precision / 1000.0))
     on conflict (owner_id) do update
     set new_email = excluded.new_email, code_hash = excluded.code_hash, attempts = 0,
         expires_at = excluded.expires_at, created_at = now()`,
    [ownerId, newEmail, hashCode(ownerId, code), now + CURRENT_CODE_TTL_MS],
  );
  return code;
}

export type CurrentCodeCheck = "ok" | "wrong" | "expired";

/** Checks the code from the current inbox for this new email. A right code is used up; too many wrong ones end the request. */
export async function checkCurrentCode(settings: SupabaseSettings, ownerId: string, newEmail: string, code: string, now = Date.now()): Promise<CurrentCodeCheck> {
  const rows = await query<{ code_hash: string; attempts: number; expired: boolean }>(
    settings,
    `select code_hash, attempts, expires_at <= to_timestamp($3::double precision / 1000.0) as expired
     from public.email_change_requests where owner_id = $1::uuid and new_email = $2`,
    [ownerId, newEmail, now],
  );
  const row = rows[0];
  if (!row || row.expired || row.attempts >= MAX_CODE_TRIES) {
    if (row) await query(settings, "delete from public.email_change_requests where owner_id = $1::uuid", [ownerId]);
    return "expired";
  }
  const expected = Buffer.from(row.code_hash, "hex");
  const given = Buffer.from(hashCode(ownerId, code.trim()), "hex");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await query(settings, "update public.email_change_requests set attempts = attempts + 1 where owner_id = $1::uuid", [ownerId]);
    return "wrong";
  }
  await query(settings, "delete from public.email_change_requests where owner_id = $1::uuid", [ownerId]);
  return "ok";
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Tells the current address that a change to another email was confirmed from it. */
export function emailChangeNotice(newEmail: string): EmailContent {
  const line = `Your Alfred account is moving to ${newEmail}. If you didn’t ask for this, reply to this email and we’ll stop it.`;
  return {
    subject: "Your Alfred email is changing",
    text: line,
    html: `<p style="font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Helvetica,Arial,sans-serif;font-size:15px;line-height:22px;color:#1c1c1e">${escape(line)}</p>`,
  };
}
