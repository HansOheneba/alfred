import { connection } from "next/server";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { logError } from "@/lib/log";
import { loadMilestonesHome } from "@/lib/milestones/home";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { requireOwner } from "@/lib/web/api";
import { appOverview } from "@/lib/web/app-overview";
import { loadOverview } from "@/lib/web/overview";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(): Promise<Response> {
  await connection();
  try {
    const owner = await requireOwner();
    if (owner instanceof Response) {
      const responseHeaders = new Headers(owner.headers);
      for (const [name, value] of Object.entries(headers)) responseHeaders.set(name, value);
      return new Response(owner.body, { status: owner.status, headers: responseHeaders });
    }
    const { profile, settings } = owner;
    const [overview, milestones] = await Promise.all([
      loadOverview(profile, settings, { preset: "all", category: null, filters: parseOverviewTransactionFilters("") }),
      loadMilestonesHome(settings.supabase, profile.profileId, profile.timezone, new Date()).catch((error) => {
        logError("milestones_overview", error);
        return null;
      }),
    ]);
    return Response.json({ ok: true, ownerId: profile.profileId, overview: { ...appOverview(overview), milestones } }, { headers });
  } catch (error) {
    if (error instanceof DurableDisplayUpdating) return Response.json({ ok: false, updating: true, text: error.message }, { status: 202, headers });
    logError("app_overview", error);
    return Response.json({ ok: false, text: "Your finances could not be loaded. Please try again." }, { status: 503, headers });
  }
}
