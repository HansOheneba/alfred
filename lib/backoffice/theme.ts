export const TEAM_THEMES = ["light", "dark", "system"] as const;
export type TeamTheme = (typeof TEAM_THEMES)[number];

export const TEAM_THEME_COOKIE = "alfred-team-theme";

export const parseTeamTheme = (value: unknown): TeamTheme => (TEAM_THEMES as readonly unknown[]).includes(value) ? (value as TeamTheme) : "system";

export const teamThemeCookie = (theme: TeamTheme) => `${TEAM_THEME_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;

export function themeInCookies(cookies: string): TeamTheme | null {
  const saved = cookies.split(/;\s*/).find((part) => part.startsWith(`${TEAM_THEME_COOKIE}=`))?.slice(TEAM_THEME_COOKIE.length + 1);
  return saved === undefined ? null : parseTeamTheme(saved);
}

export function shownTheme(choice: TeamTheme, prefersDark: boolean | null): "light" | "dark" | undefined {
  if (choice !== "system") return choice;
  return prefersDark === null ? undefined : prefersDark ? "dark" : "light";
}
