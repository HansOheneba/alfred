import { ADMIN_HOST, hostOf } from "@/lib/web/cookie-domain";

export const TEAM_TABS = ["waitlist", "feedback", "usage", "log", "announcements", "settings"] as const;
export type TeamTab = (typeof TEAM_TABS)[number];

export const isTeamTab = (value: string): value is TeamTab => (TEAM_TABS as readonly string[]).includes(value);

export function teamBase(host: string | null | undefined): "/" | "/team/" {
  return hostOf(host) === ADMIN_HOST ? "/" : "/team/";
}
