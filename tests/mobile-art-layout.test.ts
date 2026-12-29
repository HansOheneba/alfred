import { describe, expect, it } from "vitest";

import { daysSaid, joinedDays, stretchOf } from "../apps/mobile/src/components/art/layout";

const week = (marks: string) => [...marks].map((mark) => ({ done: mark === "x" }));

describe("the row of days", () => {
  it.each([
    ["xxxxx..", [{ from: 0, to: 4 }]],
    ["x.xx...", [{ from: 0, to: 0 }, { from: 2, to: 3 }]],
    ["x.x.x.x", [{ from: 0, to: 0 }, { from: 2, to: 2 }, { from: 4, to: 4 }, { from: 6, to: 6 }]],
    ["xxxxxxx", [{ from: 0, to: 6 }]],
    [".......", []],
  ])("joins neighbouring done days in %s", (marks, runs) => {
    expect(joinedDays(week(marks))).toEqual(runs);
  });

  it("runs the bar from the first day's centre to the last day's", () => {
    expect(stretchOf({ from: 0, to: 6 })).toEqual({ left: "0%", right: "0%" });
    expect(stretchOf({ from: 3, to: 3 })).toEqual({ left: "50%", right: "50%" });
    expect(stretchOf({ from: 0, to: 3 })).toEqual({ left: "0%", right: "50%" });
  });

  it.each([
    [".......", "No check-ins this week"],
    ["..x....", "Checked in Wednesday"],
    ["x.xx...", "Checked in Monday, Wednesday and Thursday"],
    ["xxxxxxx", "Checked in every day this week"],
  ])("says %s out loud", (marks, said) => {
    expect(daysSaid(week(marks))).toBe(said);
  });
});
