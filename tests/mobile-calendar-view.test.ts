import { describe, expect, it } from "vitest";

import { dayFigures, dayPeriod, monthGrid, monthPeriod, nextPeriod, periodName } from "../apps/mobile/src/lib/calendar-view";
import { activityPath, isPlainQuery } from "../apps/mobile/src/lib/overview-view";

describe("the calendar", () => {
  it("starts weeks on Monday and holds every day of the month", () => {
    const december = monthGrid("2026-12");
    expect(december.indexOf("2026-12-01")).toBe(1);
    expect(december).toHaveLength(35);
    expect(monthGrid("2027-02")).toHaveLength(28);
    expect(monthGrid("2028-02").filter(Boolean).at(-1)).toBe("2028-02-29");
    expect(monthGrid("2026-11").indexOf("2026-11-01")).toBe(6);
  });

  it("steps by day once a day is picked, and stops at the first month and today", () => {
    const range = { first: "2026-11", today: "2026-12-29" };
    expect(nextPeriod(dayPeriod("2026-12-01"), -1, range)).toEqual({ month: "2026-11", day: "2026-11-30" });
    expect(nextPeriod(dayPeriod("2026-12-29"), 1, range)).toBeNull();
    expect(nextPeriod(dayPeriod("2026-11-01"), -1, range)).toBeNull();
    expect(nextPeriod(monthPeriod("2026-12"), -1, range)).toEqual({ month: "2026-11", day: null });
    expect(nextPeriod(monthPeriod("2026-12"), 1, range)).toBeNull();
    expect(nextPeriod(monthPeriod("2026-11"), -1, range)).toBeNull();
  });

  it("names a day or a month", () => {
    expect(periodName(dayPeriod("2026-12-05"))).toBe("5 Dec");
    expect(periodName(monthPeriod("2026-12"))).toBe("Dec 2026");
  });

  it("asks the server for one day, and reads a day with nothing as zero", () => {
    const query = { show: "all", search: "", day: "2026-12-05" } as const;
    expect(isPlainQuery(query)).toBe(false);
    expect(activityPath(query, null)).toContain("tx_day=2026-12-05");
    expect(dayFigures([{ date: "2026-12-05", spent: 4500, income: 0 }], "2026-12-05")).toEqual({ spent: 4500, income: 0 });
    expect(dayFigures([], "2026-12-05")).toEqual({ spent: 0, income: 0 });
  });
});
