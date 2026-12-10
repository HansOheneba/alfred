import { hashIngestToken } from "@/lib/bank/store";
import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export const KEPT_KEYS = 5;

export type RejectedReason = "old_key";

const ACCOUNT = /^[0-9a-f]{16}$/;

export async function replaceIngestKey(settings: SupabaseSettings, ownerId: string, hash: string, account: string): Promise<void> {
  await query(
    settings,
    `with retired as (
       insert into public.ingest_token_history (token_hash, owner_id)
       select token_hash, owner_id from public.ingest_tokens where owner_id = $1::uuid and token_hash <> $2
       on conflict (token_hash) do nothing
       returning 1
     )
     insert into public.ingest_tokens (owner_id, token_hash, account) values ($1::uuid, $2, $3)
     on conflict (owner_id) do update set token_hash = excluded.token_hash, account = excluded.account, created_at = now(), last_used_at = null,
       last_rejected_at = null, last_rejected_reason = null`,
    [ownerId, hash, account],
  );
  await query(
    settings,
    `delete from public.ingest_token_history where owner_id = $1::uuid and token_hash not in (
       select token_hash from public.ingest_token_history where owner_id = $1::uuid order by retired_at desc limit $2
     )`,
    [ownerId, KEPT_KEYS],
  );
}

export async function forgetEarlierKeys(settings: SupabaseSettings, ownerId: string): Promise<void> {
  await query(settings, "delete from public.ingest_token_history where owner_id = $1::uuid", [ownerId]);
}

export async function ownerOfIngestKey(settings: SupabaseSettings, token: string): Promise<{ ownerId: string; testMode: boolean } | null> {
  const rows = await query<{ owner_id: string; test_mode: boolean }>(
    settings,
    `update public.ingest_tokens t set last_used_at = now()
     where t.owner_id = (
       select owner_id from public.ingest_tokens where token_hash = $1
       union all
       select owner_id from public.ingest_token_history where token_hash = $1
       limit 1
     )
     returning t.owner_id::text, t.test_mode`,
    [hashIngestToken(token)],
  );
  return rows[0] ? { ownerId: rows[0].owner_id, testMode: rows[0].test_mode === true } : null;
}

export async function noteRejected(settings: SupabaseSettings, account: string | null, reason: RejectedReason): Promise<void> {
  if (!account || !ACCOUNT.test(account)) return;
  await query(settings, "update public.ingest_tokens set last_rejected_at = now(), last_rejected_reason = $2 where account = $1", [account, reason]);
}
