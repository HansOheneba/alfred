import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { AI_GETS, AI_PERMISSION, AI_TEXT, agreed } from "../apps/mobile/src/lib/ai-view";

describe("asking before data goes to Claude", () => {
  it("counts only a yes to the current wording", () => {
    expect(agreed(AI_PERMISSION)).toBe(true);
    expect(agreed("2026-01-01")).toBe(false);
    expect(agreed(null)).toBe(false);
  });

  it("names who gets the data and each kind they get", () => {
    expect(AI_TEXT).toContain("Claude");
    expect(AI_TEXT).toContain("Anthropic");
    const said = AI_GETS.map(({ title, detail }) => `${title} ${detail}`).join(" ");
    for (const kind of ["type", "Photos", "payments", "people", "payment texts"]) expect(said).toContain(kind);
  });

  it("stands between signing in and every page of the app", () => {
    const layout = readFileSync("apps/mobile/src/app/_layout.tsx", "utf8");
    const gate = layout.indexOf("permission === 'needed'");
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(layout.indexOf("<Stack screenOptions"));
  });
});
