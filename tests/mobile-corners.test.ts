import { globSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/** Drawings of other things (a phone, the Shortcuts app, the iPhone keyboard), which keep the corners of what they show. */
const DRAWINGS = ["automation/step-cards", "automation/walkthrough", "settings/appearance-sheet", "budgets/number-pad", "art/texts-to-alfred"];
/** Bars, dots and strokes thinner than a control. */
const THIN = 6;

function oddCorners(source: string): string[] {
  return [...source.matchAll(/\{[^{}]*\}/g)].flatMap(([style]) =>
    [...style.matchAll(/border\w*Radius: ([\d.]+)/g)]
      .map((found) => Number(found[1]))
      .filter((radius) => radius > THIN && ![...style.matchAll(/\b(?:minHeight|height): ([\d.]+)/g)].some((found) => Number(found[1]) === radius * 2))
      .map((radius) => `${radius} in ${style.slice(0, 80)}`),
  );
}

describe("the app's corners", () => {
  it("come from Corners, or are exactly half a control's height", () => {
    const files = globSync("apps/mobile/src/**/*.tsx").filter((file) => !DRAWINGS.some((name) => file.includes(name)));
    expect(files.length).toBeGreaterThan(50);
    expect(files.flatMap((file) => oddCorners(readFileSync(file, "utf8")).map((odd) => `${file}: ${odd}`))).toEqual([]);
  });

  it("notices a corner of its own", () => {
    expect(oddCorners("{ height: 44, borderRadius: 14 }")).toHaveLength(1);
    expect(oddCorners("{ height: 44, borderRadius: 22 }")).toEqual([]);
  });
});
