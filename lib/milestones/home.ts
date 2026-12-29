import type { SupabaseSettings } from "@/lib/config";
import type { Milestones } from "@/lib/milestones/progress";
import { loadMilestones, loggedForYouToday, type LoggedForYou } from "@/lib/milestones/store";

export async function loadMilestonesHome(settings: SupabaseSettings, ownerId: string, timezone: string, now: Date): Promise<{ progress: Milestones; loggedForYou: LoggedForYou[] } | null> {
  const [progress, loggedForYou] = await Promise.all([loadMilestones(settings, ownerId, timezone, now), loggedForYouToday(settings, ownerId, timezone, now)]);
  return progress ? { progress, loggedForYou } : null;
}
