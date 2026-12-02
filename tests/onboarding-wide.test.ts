import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));

const { OnboardingFlow } = await import("@/app/onboarding/onboarding-flow");

const html = renderToStaticMarkup(createElement(OnboardingFlow, { ownerId: "00000000-0000-4000-8000-0000000000a1", name: "Pyro", currency: "USD" }));
const css = await readFile(new URL("../app/onboarding/onboarding.css", import.meta.url), "utf8");

/** The part of a section's markup between its opening tag and the next screen. */
function screen(label: string): string {
  const start = html.indexOf(`aria-label="${label}"`);
  expect(start, label).toBeGreaterThan(-1);
  const next = html.indexOf('class="screen', start + 1);
  return html.slice(start, next === -1 ? undefined : next);
}

/** The rules inside the wide-window media query. */
function wideRules(): string {
  const at = css.indexOf("@media (min-width:1024px)");
  expect(at, "a wide-window layout").toBeGreaterThan(-1);
  return css.slice(at);
}

describe("onboarding on a wide window", () => {
  it("gives every screen a picture for the left column", () => {
    for (const label of ["Welcome", "Set up with Alfred", "Check-in times", "Reminders", "Log your first spend"]) {
      expect(screen(label), label).toMatch(/class="[^"]*\bart\b/);
    }
  });

  it("lays each screen out in two columns, the picture on the left in its own panel", () => {
    const wide = wideRules();
    expect(wide).toMatch(/\.screen[^{]*\{[^}]*display:grid[^}]*grid-template-columns:[^;}]+ [^;}]+/);
    expect(wide).toMatch(/\.screen::before\{[^}]*grid-column:1/);
    expect(wide).toMatch(/\.screen \.art\{[^}]*grid-column:1/);
  });

  it("keeps the phone layout below the wide breakpoint", () => {
    const narrow = css.slice(0, css.indexOf("@media (min-width:1024px)"));
    expect(narrow).not.toMatch(/grid-template-columns:minmax/);
    expect(narrow).toMatch(/\.stage\{[^}]*max-width:480px/);
  });
});
