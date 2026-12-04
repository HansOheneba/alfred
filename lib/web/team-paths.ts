import { ADMIN_HOST, hostOf } from "@/lib/web/cookie-domain";

/** The back office's tabs. On admin.alfred they sit at the top (/waitlist); everywhere else under /team. */
export const TEAM_TABS = ["waitlist", "feedback", "usage", "log", "announcements", "settings"] as const;
export type TeamTab = (typeof TEAM_TABS)[number];

export const isTeamTab = (value: string): value is TeamTab => (TEAM_TABS as readonly string[]).includes(value);

/** Where the tabs live on this address: "/" on the admin address, "/team/" anywhere else. */
export function teamBase(host: string | null | undefined): "/" | "/team/" {
  return hostOf(host) === ADMIN_HOST ? "/" : "/team/";
}
