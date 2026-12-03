/**
 * The back office's own Light / Dark / System choice. It is kept in its own cookie and
 * applied on the back office's root element only, so the app's appearance (its
 * localStorage choice and <html data-theme>) is never read or changed by it.
 */
export const TEAM_THEMES = ["light", "dark", "system"] as const;
export type TeamTheme = (typeof TEAM_THEMES)[number];

export const TEAM_THEME_COOKIE = "alfred-team-theme";

export const parseTeamTheme = (value: unknown): TeamTheme => (TEAM_THEMES as readonly unknown[]).includes(value) ? (value as TeamTheme) : "system";

/** The cookie for a choice: a year, every path on this address, never sent to other sites. */
export const teamThemeCookie = (theme: TeamTheme) => `${TEAM_THEME_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;

/** The choice saved in a document.cookie string, if any. */
export function themeInCookies(cookies: string): TeamTheme | null {
  const saved = cookies.split(/;\s*/).find((part) => part.startsWith(`${TEAM_THEME_COOKIE}=`))?.slice(TEAM_THEME_COOKIE.length + 1);
  return saved === undefined ? null : parseTeamTheme(saved);
}

/** What the root element shows: light or dark, or nothing yet for System before the browser says which. */
export function shownTheme(choice: TeamTheme, prefersDark: boolean | null): "light" | "dark" | undefined {
  if (choice !== "system") return choice;
  return prefersDark === null ? undefined : prefersDark ? "dark" : "light";
}
