import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";

import { getDatabaseSettings, readPublicStatus } from "@/lib/env";
import { AMOUNT_WIDTH_READY_SQL, amountWidth, schemaReady } from "@/lib/supabase/finance-capabilities";

/** Whether the caller sent the cron secret, which is the only way to see which parts are set up. */
function trusted(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  const amounts = await amountWidth(async () => schemaReady(getDatabaseSettings(), AMOUNT_WIDTH_READY_SQL));
  const status = amounts === "narrow" ? "failing" : "ok";
  const code = status === "ok" ? 200 : 503;
  if (!trusted(request)) return Response.json({ status }, { status: code });
  return Response.json({ status, checks: { ...readPublicStatus(), amounts } }, { status: code });
}
