import { cookies } from "next/headers";

import { passHolder, TEAM_PASS_COOKIE } from "@/lib/backoffice/team-pass";
import { getDatabaseSettings } from "@/lib/env";

export type TeamAccess = { kind: "member"; memberId: string } | { kind: "signed_out" };

/**
 * Who may use the team's tools: a device holding a back-office pass, which only a team
 * member can get, by a code sent to their email. Being signed in to Alfred doesn't count,
 * and a link in the team's alert email isn't enough on its own, since an email can be forwarded.
 */
export async function teamGate(): Promise<TeamAccess> {
  const memberId = await passHolder(getDatabaseSettings(), (await cookies()).get(TEAM_PASS_COOKIE)?.value);
  return memberId ? { kind: "member", memberId } : { kind: "signed_out" };
}
