import { describe, expect, it } from "vitest";

import { covered, placeAt, stretch } from "@/apps/mobile/src/lib/tab-slide";

const WIDTH = 292; // Four tabs of 70, and 6 either side.

describe("sliding between tabs", () => {
  it("puts the middle of each tab on a whole number", () => {
    expect([41, 111, 181, 251].map((x) => placeAt(x, WIDTH, 4))).toEqual([0, 1, 2, 3]);
  });

  it("follows the finger between tabs", () => {
    expect(placeAt(76, WIDTH, 4)).toBe(0.5);
  });

  it("stops at the first and last tabs when the finger leaves the bar", () => {
    expect(placeAt(-200, WIDTH, 4)).toBe(0);
    expect(placeAt(900, WIDTH, 4)).toBe(3);
  });

  it("stays put before the bar has been measured", () => {
    expect(placeAt(100, 0, 4)).toBe(0);
  });

  it("shares the highlight between the two tabs the pill is between", () => {
    expect([0, 1, 2, 3].map((tab) => covered(tab, 1.25))).toEqual([0, 0.75, 0.25, 0]);
  });

  it("stretches while catching up, up to a limit", () => {
    expect(stretch(2, 2)).toBe(0);
    expect(stretch(0, 0.5)).toBeCloseTo(0.15);
    expect(stretch(0, 3)).toBe(0.22);
  });
});
