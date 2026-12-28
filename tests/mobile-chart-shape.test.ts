import { describe, expect, it } from "vitest";

import { axisLabel, axisTicks, slicePath } from "../apps/mobile/src/lib/chart-shape";

describe("a drawn chart's axis", () => {
  it.each([[[120, 80, 45]], [[0.4, 0.9]], [[12_500, 48_000]], [[-300, 900]], [[-50, -10]], [[0, 0]]])("covers zero and every value of %j in a few even steps", (values) => {
    const ticks = axisTicks(values);
    expect(ticks[0]).toBeLessThanOrEqual(Math.min(0, ...values));
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(Math.max(0, ...values));
    expect(ticks).toContain(0);
    expect(ticks.length).toBeLessThanOrEqual(7);
    const step = ticks.length > 1 ? ticks[1] - ticks[0] : 0;
    ticks.slice(1).forEach((tick, index) => expect(tick - ticks[index]).toBeCloseTo(step));
  });

  it("shortens thousands and millions", () => {
    expect([0, 950, 1200, 20_000, -1500, 2_500_000].map(axisLabel)).toEqual(["0", "950", "1.2k", "20k", "-1.5k", "2.5m"]);
  });
});

describe("a ring's slices", () => {
  const ring = { middle: 75, inner: 44, outer: 70 };

  it("start where the one before ended", () => {
    const end = /1 ([\d.]+ [\d.]+) L/.exec(slicePath(0, 0.3, ring))?.[1];
    expect(slicePath(0.3, 1, ring).startsWith(`M${end} `)).toBe(true);
  });

  it("still draw when one slice is everything", () => {
    const [, start, end] = /^M([\d.]+ [\d.]+) .* 1 ([\d.]+ [\d.]+) L/.exec(slicePath(0, 1, ring)) ?? [];
    expect(start).not.toBe(end);
  });
});
