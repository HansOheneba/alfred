import { cookies, headers } from "next/headers";

import { availableSources, pageSource, SOURCES, type Source } from "@/lib/backoffice/sources";
import { parseTeamTheme, TEAM_THEME_COOKIE } from "@/lib/backoffice/theme";
import { teamBase, type TeamTab } from "@/lib/web/team-paths";
import type { TeamPlace } from "./team-shell";

/** Where a team page is, and the back office theme, read once at the page boundary. Reads no settings, so it can run before the gate. */
export async function teamPlace(rawSource: unknown): Promise<TeamPlace> {
  // A rewritten request reaches the page with the server's own host; the address the person
  // used is in x-forwarded-host. It only picks the links' base path, so nothing is trusted on it.
  const sent = await headers();
  const base = teamBase(sent.get("x-forwarded-host") ?? sent.get("host"));
  const theme = parseTeamTheme((await cookies()).get(TEAM_THEME_COOKIE)?.value);
  return { base, source: pageSource(rawSource), sources: availableSources(), theme };
}

/** The database a page reads: only called once the gate has let a team member through. */
export function databaseOf(place: Pick<TeamPlace, "source">): Source {
  // pageSource only picks staging when it is set up, so this never stands in live for staging.
  const target = SOURCES[place.source]();
  if (!target) throw new Error(`The ${place.source} database isn't set up.`);
  return target;
}

/** Where to come back to after signing in. */
export const returnTo = (place: Pick<TeamPlace, "base">, tab: TeamTab) => `${place.base}${tab}`;
