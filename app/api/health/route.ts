import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";

import { databaseLock, INVITE_GATE_SQL, PASSWORD_RULE_SQL, signUpClosed } from "@/lib/auth/invite-gate";
import { openSignUpOn, TICKETS_READY_SQL } from "@/lib/auth/open-sign-up";
import { getDatabaseSettings, readPublicStatus } from "@/lib/env";
import { query } from "@/lib/supabase/connection";
import { AMOUNT_WIDTH_READY_SQL, amountWidth, schemaReady } from "@/lib/supabase/finance-capabilities";

function trusted(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  const ready = (sql: string) => async () => (await query<{ ready: boolean | null }>(getDatabaseSettings(), sql))[0]?.ready ?? null;
  const [amounts, gate, signUp, passwordRule, tickets] = await Promise.all([
    amountWidth(async () => schemaReady(getDatabaseSettings(), AMOUNT_WIDTH_READY_SQL)),
    databaseLock(ready(INVITE_GATE_SQL)),
    signUpClosed(
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim(),
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
    ),
    databaseLock(ready(PASSWORD_RULE_SQL)),
    openSignUpOn() ? databaseLock(ready(TICKETS_READY_SQL)) : "closed",
  ]);
  const locked = (check: string) => check === "on" || (check === "unknown" && !process.env.VERCEL_ENV);
  const status = amounts === "narrow" || !locked(gate) || !locked(signUp) || !locked(passwordRule) || (tickets !== "closed" && !locked(tickets)) ? "failing" : "ok";
  const code = status === "ok" ? 200 : 503;
  if (!trusted(request)) return Response.json({ status }, { status: code });
  return Response.json({ status, checks: { ...readPublicStatus(), amounts, inviteGate: gate, signUpClosed: signUp, passwordRule, openSignUp: tickets } }, { status: code });
}
