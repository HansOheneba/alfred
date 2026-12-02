import { connection } from "next/server";

import { getDatabaseSettings, readPublicStatus } from "@/lib/env";
import { AMOUNT_WIDTH_READY_SQL, amountWidth, schemaReady } from "@/lib/supabase/finance-capabilities";

export async function GET(): Promise<Response> {
  await connection();
  const checks = readPublicStatus();
  const amounts = await amountWidth(async () => schemaReady(getDatabaseSettings(), AMOUNT_WIDTH_READY_SQL));
  return Response.json({ status: amounts === "narrow" ? "failing" : "ok", checks: { ...checks, amounts } }, { status: amounts === "narrow" ? 503 : 200 });
}
