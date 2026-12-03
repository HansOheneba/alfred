import { getDatabaseSettings } from "@/lib/env";
import { getAuthUser } from "@/lib/supabase/session";
import { createSupabaseTeamStore } from "@/lib/team/store";

export type TeamAccess = { kind: "member"; memberId: string } | { kind: "signed_out" } | { kind: "not_member" };

/**
 * Who may use the team's tools, such as letting someone in from the waitlist: a
 * signed-in team member. A link in the team's alert email isn't enough on its own,
 * since an email can be forwarded.
 */
export async function teamGate(): Promise<TeamAccess> {
  const user = await getAuthUser();
  if (!user) return { kind: "signed_out" };
  return (await createSupabaseTeamStore(getDatabaseSettings()).isMember(user.id)) ? { kind: "member", memberId: user.id } : { kind: "not_member" };
}
