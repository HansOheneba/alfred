import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

/**
 * Setting a password needs a recent sign-in: within the last 10 minutes, or a
 * fresh code from the person's own inbox. A borrowed or left-open session
 * alone can't set a password and so take over the account.
 */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_TRIES = 5;
/** How long the database lets the server's own password save through once the check has passed. */
const WINDOW_SECONDS = 60;

export function signedInRecently(signedInAtSeconds: number, now = Date.now()): boolean {
  return signedInAtSeconds > 0 && now - signedInAtSeconds * 1000 <= RECENT_SIGN_IN_MS;
}

const hashCode = (ownerId: string, code: string) => createHash("sha256").update(`password:${ownerId}:${code}`).digest("hex");

/** Saves a fresh code for the person's inbox, replacing any earlier one; returns the code to email. */
export async function startPasswordCode(settings: SupabaseSettings, ownerId: string, now = Date.now()): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await query(
    settings,
    `insert into public.password_changes (owner_id, code_hash, attempts, code_expires_at, allowed_until)
     values ($1::uuid, $2, 0, to_timestamp($3::double precision / 1000.0), null)
     on conflict (owner_id) do update
     set code_hash = excluded.code_hash, attempts = 0, code_expires_at = excluded.code_expires_at,
         allowed_until = null, created_at = now()`,
    [ownerId, hashCode(ownerId, code), now + CODE_TTL_MS],
  );
  return code;
}

export type PasswordCodeCheck = "ok" | "wrong" | "expired";

/** Checks the inbox code. A right one is used up; too many wrong ones end it. */
export async function checkPasswordCode(settings: SupabaseSettings, ownerId: string, code: string, now = Date.now()): Promise<PasswordCodeCheck> {
  const rows = await query<{ code_hash: string | null; attempts: number; expired: boolean }>(
    settings,
    `select code_hash, attempts, coalesce(code_expires_at <= to_timestamp($2::double precision / 1000.0), true) as expired
     from public.password_changes where owner_id = $1::uuid`,
    [ownerId, now],
  );
  const row = rows[0];
  if (!row?.code_hash || row.expired || row.attempts >= MAX_CODE_TRIES) {
    if (row) await query(settings, "delete from public.password_changes where owner_id = $1::uuid", [ownerId]);
    return "expired";
  }
  const expected = Buffer.from(row.code_hash, "hex");
  const given = Buffer.from(hashCode(ownerId, code.trim()), "hex");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await query(settings, "update public.password_changes set attempts = attempts + 1 where owner_id = $1::uuid", [ownerId]);
    return "wrong";
  }
  return "ok";
}

/** Opens the short window in which the database accepts this person's new password. The save itself closes it. */
export async function allowPasswordChange(settings: SupabaseSettings, ownerId: string): Promise<void> {
  await query(
    settings,
    `insert into public.password_changes (owner_id, code_hash, attempts, code_expires_at, allowed_until)
     values ($1::uuid, null, 0, null, now() + make_interval(secs => $2))
     on conflict (owner_id) do update
     set code_hash = null, attempts = 0, code_expires_at = null, allowed_until = excluded.allowed_until`,
    [ownerId, WINDOW_SECONDS],
  );
}

/** Closes the window again when the save didn't go through, so nothing else can use it. */
export async function closePasswordChange(settings: SupabaseSettings, ownerId: string): Promise<void> {
  await query(settings, "delete from public.password_changes where owner_id = $1::uuid", [ownerId]);
}
