import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { chooseTeamTheme, TeamRoot } from "@/app/team/team-root";
import { parseTeamTheme, shownTheme, TEAM_THEME_COOKIE, themeInCookies } from "@/lib/backoffice/theme";

describe("the back office theme", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads its own cookie, and System when there's none or it's unknown", () => {
    expect(themeInCookies(`alfred-appearance=dark; ${TEAM_THEME_COOKIE}=light`)).toBe("light");
    expect(themeInCookies("alfred-appearance=dark")).toBeNull();
    expect(parseTeamTheme("sepia")).toBe("system");
    expect(shownTheme("system", true)).toBe("dark");
    expect(shownTheme("system", null)).toBeUndefined();
    expect(shownTheme("light", true)).toBe("light");
  });

  it("goes on the back office's own root element, never on the page", () => {
    const html = (theme: "light" | "dark" | "system") => renderToString(createElement(TeamRoot, { theme }, "Waitlist"));
    expect(html("dark")).toBe('<div class="team" data-theme="dark">Waitlist</div>');
    expect(html("light")).toBe('<div class="team" data-theme="light">Waitlist</div>');
    // System waits for the browser to say light or dark.
    expect(html("system")).toBe('<div class="team">Waitlist</div>');
  });

  it("saves a choice in its own cookie and leaves the app's theme alone", () => {
    const root = { dataset: {} as Record<string, string> };
    const written: string[] = [];
    const storage = { setItem: vi.fn() };
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("document", { documentElement: root, set cookie(value: string) { written.push(value); }, get cookie() { return written.join("; "); } });
    chooseTeamTheme("dark");
    expect(written).toEqual([`${TEAM_THEME_COOKIE}=dark; Path=/; Max-Age=31536000; SameSite=Lax`]);
    expect(root.dataset).toEqual({});
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("has light and dark tokens for its root, so it can differ from the app", () => {
    const tokens = readFileSync("app/theme.css", "utf8");
    expect(tokens).toContain(':root, .team[data-theme="light"] {');
    expect(tokens).toContain(':root[data-theme="dark"], .team[data-theme="dark"] {');
  });
});
