import { cookies } from "next/headers";

import { passHolder, TEAM_PASS_COOKIE } from "@/lib/backoffice/team-pass";
import { getDatabaseSettings } from "@/lib/env";

export type TeamAccess = { kind: "member"; memberId: string } | { kind: "signed_out" };

export async function teamGate(): Promise<TeamAccess> {
  const memberId = await passHolder(getDatabaseSettings(), (await cookies()).get(TEAM_PASS_COOKIE)?.value);
  return memberId ? { kind: "member", memberId } : { kind: "signed_out" };
}
