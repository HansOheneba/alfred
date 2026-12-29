import { cookies, headers } from "next/headers";

import { availableSources, pageSource, SOURCES, type Source } from "@/lib/backoffice/sources";
import { parseTeamTheme, TEAM_THEME_COOKIE } from "@/lib/backoffice/theme";
import { teamBase } from "@/lib/web/team-paths";
import type { TeamPlace } from "./team-shell";

export async function teamPlace(rawSource: unknown): Promise<TeamPlace> {
  const sent = await headers();
  const base = teamBase(sent.get("x-forwarded-host") ?? sent.get("host"));
  const theme = parseTeamTheme((await cookies()).get(TEAM_THEME_COOKIE)?.value);
  return { base, source: pageSource(rawSource), sources: availableSources(), theme };
}

export function databaseOf(place: Pick<TeamPlace, "source">): Source {
  const target = SOURCES[place.source]();
  if (!target) throw new Error(`The ${place.source} database isn't set up.`);
  return target;
}

