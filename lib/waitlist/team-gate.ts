import { getDatabaseSettings } from "@/lib/env";
import { getAuthUser } from "@/lib/supabase/session";
import { createSupabaseTeamStore } from "@/lib/team/store";

export type TeamGate = "member" | "signed_out" | "not_member";

/**
 * Who may let someone in from the waitlist: a signed-in team member. The link in
 * the team's alert email isn't enough on its own, since an email can be forwarded.
 */
export async function teamGate(): Promise<TeamGate> {
  const user = await getAuthUser();
  if (!user) return "signed_out";
  return (await createSupabaseTeamStore(getDatabaseSettings()).isMember(user.id)) ? "member" : "not_member";
}
