import { headers } from "next/headers";

import { availableSources, pageSource, SOURCES, type Source } from "@/lib/backoffice/sources";
import { teamBase, type TeamTab } from "@/lib/web/team-paths";
import type { TeamPlace } from "./team-shell";

/** Where a team page is, read once at the page boundary, and the database it reads. */
export async function teamPlace(rawSource: unknown): Promise<TeamPlace & { target: Source }> {
  // A rewritten request reaches the page with the server's own host; the address the person
  // used is in x-forwarded-host. It only picks the links' base path, so nothing is trusted on it.
  const sent = await headers();
  const base = teamBase(sent.get("x-forwarded-host") ?? sent.get("host"));
  const source = pageSource(rawSource);
  // pageSource only picks staging when it is set up, so this never stands in live for staging.
  const target = SOURCES[source]();
  if (!target) throw new Error(`The ${source} database isn't set up.`);
  return { base, source, sources: availableSources(), target };
}

/** Where to come back to after signing in. */
export const returnTo = (place: Pick<TeamPlace, "base">, tab: TeamTab) => `${place.base}${tab}`;
