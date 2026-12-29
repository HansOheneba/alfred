import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_TRIES = 5;

export function signedInRecently(signedInAtSeconds: number, now = Date.now()): boolean {
  return signedInAtSeconds > 0 && now - signedInAtSeconds * 1000 <= RECENT_SIGN_IN_MS;
}

const hashCode = (ownerId: string, code: string) => createHash("sha256").update(`password:${ownerId}:${code}`).digest("hex");

export async function startPasswordCode(settings: SupabaseSettings, ownerId: string, now = Date.now()): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await query(
    settings,
    `insert into public.password_changes (owner_id, code_hash, attempts, code_expires_at)
     values ($1::uuid, $2, 0, to_timestamp($3::double precision / 1000.0))
     on conflict (owner_id) do update
     set code_hash = excluded.code_hash, attempts = 0, code_expires_at = excluded.code_expires_at, created_at = now()`,
    [ownerId, hashCode(ownerId, code), now + CODE_TTL_MS],
  );
  return code;
}

export type PasswordCodeCheck = "ok" | "wrong" | "expired";

export async function checkPasswordCode(settings: SupabaseSettings, ownerId: string, code: string, now = Date.now()): Promise<PasswordCodeCheck> {
  const rows = await query<{ code_hash: string; attempts: number; expired: boolean }>(
    settings,
    `update public.password_changes set attempts = attempts + 1
     where owner_id = $1::uuid
     returning code_hash, attempts, code_expires_at <= to_timestamp($2::double precision / 1000.0) as expired`,
    [ownerId, now],
  );
  const row = rows[0];
  if (!row) return "expired";
  if (row.expired || row.attempts > MAX_CODE_TRIES) {
    await query(settings, "delete from public.password_changes where owner_id = $1::uuid", [ownerId]);
    return "expired";
  }
  const expected = Buffer.from(row.code_hash, "hex");
  const given = Buffer.from(hashCode(ownerId, code.trim()), "hex");
  return expected.length === given.length && timingSafeEqual(expected, given) ? "ok" : "wrong";
}

export const SAVE_PASSWORD_SQL = `with used as (delete from public.password_changes where owner_id = $1::uuid)
update auth.users
set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"has_password": true}'::jsonb,
    updated_at = now()
where id = $1::uuid
returning id`;

export async function savePassword(settings: SupabaseSettings, ownerId: string, password: string): Promise<boolean> {
  return (await query(settings, SAVE_PASSWORD_SQL, [ownerId, password])).length === 1;
}
