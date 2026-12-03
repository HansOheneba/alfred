"use client";

import { useSyncExternalStore, type ReactNode } from "react";

import { shownTheme, teamThemeCookie, themeInCookies, type TeamTheme } from "@/lib/backoffice/theme";

const listeners = new Set<() => void>();
const DARK = "(prefers-color-scheme: dark)";

function subscribeChoice(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function subscribeDark(listener: () => void) {
  const query = matchMedia(DARK);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Saves the back office's theme and applies it at once, without reloading. */
export function chooseTeamTheme(theme: TeamTheme) {
  document.cookie = teamThemeCookie(theme);
  for (const listener of listeners) listener();
}

/** The choice as the browser has it: the cookie, or what the server read when there's none. */
export function useTeamTheme(fallback: TeamTheme = "system"): TeamTheme {
  return useSyncExternalStore(subscribeChoice, () => themeInCookies(document.cookie) ?? fallback, () => fallback);
}

/** The back office's root: its theme goes on this element only, never on <html>. */
export function TeamRoot({ theme, children }: { theme?: TeamTheme; children?: ReactNode }) {
  const choice = useTeamTheme(theme);
  const prefersDark = useSyncExternalStore(subscribeDark, () => matchMedia(DARK).matches, () => null);
  return <div className="team" data-theme={shownTheme(choice, prefersDark)}>{children}</div>;
}
