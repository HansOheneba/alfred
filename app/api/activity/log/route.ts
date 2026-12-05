import { checkInToday } from "@/lib/milestones/store";
import { readBody, requireOwner } from "@/lib/web/api";
import { handleSearchLog, searchLogBody } from "@/lib/web/search-log";

/**
 * Activity's search: `preview` reads whether the text is a payment, by chat's
 * rules; otherwise it saves that payment through chat's own save path.
 */
export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const input = await readBody(request, searchLogBody);
  if (input instanceof Response) return input;
  const response = await handleSearchLog(owner, input);
  // A payment saved from search is one they logged themselves, so it earns today for Milestones.
  if (response.ok && !("preview" in input)) {
    await checkInToday(owner.settings.supabase, { ownerId: owner.profile.profileId, timezone: owner.profile.timezone, now: new Date(), source: "log" });
  }
  return response;
}
