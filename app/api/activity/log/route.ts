import { checkInToday } from "@/lib/milestones/store";
import { readBody, requireOwner } from "@/lib/web/api";
import { handleSearchLog, searchLogBody } from "@/lib/web/search-log";

export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const input = await readBody(request, searchLogBody);
  if (input instanceof Response) return input;
  const response = await handleSearchLog(owner, input);
  if (response.ok && !("preview" in input)) {
    await checkInToday(owner.settings.supabase, { ownerId: owner.profile.profileId, timezone: owner.profile.timezone, now: new Date(), source: "log" });
  }
  return response;
}
