import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HalfFigure } from "@/app/components/glow-card";
import * as web from "@/app/components/money-format";

import * as app from "../apps/mobile/src/lib/money";

/** Amounts in minor units around every edge the formats have: zero, rounding, the million mark, compact rounding up a unit. */
const AMOUNTS = [
  0, 1, 5, 49, 50, 99, 100, 101, 149, 150, 999, 1_000, 12_345, 99_999, 100_000, 148_000, 1_234_567,
  99_999_949, 99_999_950, 99_999_999, 100_000_000, 100_000_001, 104_999_999, 105_000_000, 115_000_000, 125_000_000,
  149_999_999, 150_000_000, 999_949_999, 999_950_000, 1_000_000_000, 2_580_000_000, 99_994_999_999, 99_995_000_000,
  99_999_999_999, 100_000_000_000, 123_456_789_012, 99_950_000_000_000, 99_999_999_999_999, 100_000_000_000_000, 4_567_890_123_456_789,
];

describe("the app's money formats", () => {
  it.each(AMOUNTS.flatMap((minor) => [minor, -minor]))("writes %i the way the web does", (minor) => {
    expect(app.money(minor, "GHS")).toBe(web.money(minor, "GHS"));
    expect(app.plain(minor)).toBe(web.plain(minor));
    expect(app.whole(minor)).toBe(web.whole(minor));
    expect(app.brief(minor, "GHS")).toBe(web.brief(minor, "GHS"));
    expect(app.wholeBrief(minor)).toBe(web.wholeBrief(minor));
    expect(app.signed("+", app.money(minor, "GHS"))).toBe(web.signed("+", web.money(minor, "GHS")));
  });

  it.each(AMOUNTS)("sets %i as a big figure the way the web's Came in and Went out do", (minor) => {
    const shown = app.figure(minor);
    const webText = renderToStaticMarkup(createElement(HalfFigure, { minor, currency: "GHS" })).replace(/<[^>]+>/g, "");
    expect(`GHS${shown.number}${shown.cents}`).toBe(webText);
  });

  it("matches the web across a long run of amounts", () => {
    for (let minor = 1, step = 7; minor < 9e15; minor += step, step = Math.ceil(step * 1.37)) {
      expect([app.money(minor, "USD"), app.brief(minor, "USD"), app.wholeBrief(minor)]).toEqual([web.money(minor, "USD"), web.brief(minor, "USD"), web.wholeBrief(minor)]);
    }
  });

  it.each([[0, 0], [0, 50_000], [25_000, 50_000], [49_999, 50_000], [62_000, 50_000], [10_000_000, 1_000], [100, 0]])("says %i of %i is used as the web does", (spent, budget) => {
    expect(app.usedShare(spent, budget)).toBe(web.usedShare(spent, budget));
  });

  it.each(["2026-12-10", "2026-12-09", "2026-12-01", "2026-11-30", "2027-01-01", "2026-02-28", "2024-02-29"])("names the day %s as the web does", (date) => {
    expect(app.shortDate(date)).toBe(web.shortDate(date));
    for (const today of ["2026-12-10", "2026-12-01", "2027-01-01", "2024-03-01"]) expect(app.dayName(date, today)).toBe(web.dayName(date, today));
  });
});
