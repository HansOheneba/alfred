import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";

import { databaseLock, INVITE_GATE_SQL, PASSWORD_RULE_SQL, signUpClosed } from "@/lib/auth/invite-gate";
import { getDatabaseSettings, readPublicStatus } from "@/lib/env";
import { query } from "@/lib/supabase/connection";
import { AMOUNT_WIDTH_READY_SQL, amountWidth, schemaReady } from "@/lib/supabase/finance-capabilities";

/** Whether the caller sent the cron secret, which is the only way to see which parts are set up. */
function trusted(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/**
 * 200 when the database holds every amount, both invite-only locks are on and
 * the password rule is in place;
 * 503 when any of them is missing, so the deploy checks fail loudly. On Vercel
 * a lock that can't be confirmed counts as missing; on a laptop with no
 * Supabase it is skipped.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  const ready = (sql: string) => async () => (await query<{ ready: boolean | null }>(getDatabaseSettings(), sql))[0]?.ready ?? null;
  const [amounts, gate, signUp, passwordRule] = await Promise.all([
    amountWidth(async () => schemaReady(getDatabaseSettings(), AMOUNT_WIDTH_READY_SQL)),
    databaseLock(ready(INVITE_GATE_SQL)),
    signUpClosed(
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim(),
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
    ),
    databaseLock(ready(PASSWORD_RULE_SQL)),
  ]);
  const locked = (check: string) => check === "on" || (check === "unknown" && !process.env.VERCEL_ENV);
  const status = amounts === "narrow" || !locked(gate) || !locked(signUp) || !locked(passwordRule) ? "failing" : "ok";
  const code = status === "ok" ? 200 : 503;
  if (!trusted(request)) return Response.json({ status }, { status: code });
  return Response.json({ status, checks: { ...readPublicStatus(), amounts, inviteGate: gate, signUpClosed: signUp, passwordRule } }, { status: code });
}
