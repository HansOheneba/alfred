import { describe, expect, it, vi } from "vitest";

import { WEEKLY_GOAL as SERVER_GOAL, milestonesFor } from "@/lib/milestones/progress";
import {
  badgeState, milestonesOf, newBadge, nextBadgeWords, openDay, streakFigure, streakWords, takeNewBadge, WEEKLY_GOAL, type Badge,
} from "../apps/mobile/src/lib/milestones-view";

// Monday 7 December 2026 starts the week.
const THURSDAY = "2026-12-10";
const week = (monday: number) => [0, 1, 2].map((day) => `2026-${monday < 0 ? "11" : "12"}-${String(monday < 0 ? 30 + monday + day : monday + day).padStart(2, "0")}`);
const THREE_WEEKS = [...week(-14), ...week(-7), ...week(1)];
const store = (kept: Record<string, string> = {}) => ({
  kept,
  getItemAsync: async (key: string) => kept[key] ?? null,
  setItemAsync: async (key: string, value: string) => void (kept[key] = value),
});

describe("the streak card", () => {
  it("counts to the server's weekly goal", () => expect(WEEKLY_GOAL).toBe(SERVER_GOAL));

  it.each([
    ["a new person", [], "A new week", "3 days to reach your weekly goal"],
    ["one day in", ["2026-12-08"], "1 day this week", "2 more to reach your weekly goal"],
    ["a broken streak", [...week(-14), "2026-12-08", "2026-12-09"], "2 days this week", "1 more to start a new streak"],
    ["a running streak", [...THREE_WEEKS, "2026-12-07"], "3 weeks in a row", "1 day this week"],
    ["the goal reached earlier this week", [...THREE_WEEKS, ...week(7)], "4 weeks in a row", "3 days this week"],
    ["the goal reached today", [...THREE_WEEKS, "2026-12-07", "2026-12-08", THURSDAY], "Goal reached", "3 days this week, 4 weeks in a row"],
    ["a first goal reached today", ["2026-12-07", "2026-12-08", THURSDAY], "Goal reached", "3 days this week"],
  ])("speaks to %s", (_, days, title, sub) => {
    expect(streakWords(milestonesFor(days, THURSDAY))).toEqual({ title, sub });
  });

  it("offers today's check-in until it is done", () => {
    expect(openDay(milestonesFor(["2026-12-09"], THURSDAY))).toBe(3);
    expect(openDay(milestonesFor([THURSDAY], THURSDAY))).toBeNull();
  });

  it("shows this week's days in big when there is no streak", () => {
    expect(streakFigure(milestonesFor(THREE_WEEKS, THURSDAY))).toEqual({ number: 3, label: "weeks in a row" });
    expect(streakFigure(milestonesFor(week(7), THURSDAY))).toEqual({ number: 1, label: "week in a row" });
    expect(streakFigure(milestonesFor([THURSDAY], THURSDAY))).toEqual({ number: 1, label: "day this week" });
  });
});

describe("badges", () => {
  it("says how far the nearest one is", () => {
    expect(nextBadgeWords(milestonesFor([], THURSDAY).badges)).toBe("3 days to the next one");
    expect(nextBadgeWords(milestonesFor([...week(1), "2026-12-07", "2026-12-09", THURSDAY], THURSDAY).badges)).toBe("1 check-in to the next one");
    expect(nextBadgeWords(milestonesFor(THREE_WEEKS, THURSDAY).badges)).toBe("1 week to the next one");
    expect(nextBadgeWords(milestonesFor([...THREE_WEEKS, ...week(7)], THURSDAY).badges)).toBeNull();
  });

  it("tells new, earned and unfinished apart", () => {
    expect(milestonesFor([...week(-7), ...week(1), THURSDAY], THURSDAY).badges.map(badgeState)).toEqual(["Earned", "New", "2 of 4"]);
  });

  it("is off when the person switched Milestones off or the server is older", () => {
    expect(milestonesOf({})).toBeNull();
    expect(milestonesOf({ milestones: null })).toBeNull();
    expect(milestonesOf({ milestones: { progress: milestonesFor([], THURSDAY), loggedForYou: [] } })?.progress.badges).toHaveLength(3);
  });
});

describe("celebrating a badge", () => {
  const badge = (id: Badge["id"], earnedOn: string | null, isNew = false): Badge => ({ id, name: id, earnedOn, progress: 0, target: 1, isNew });

  it("leaves badges from before this week alone on a phone that has kept nothing", () => {
    expect(newBadge([badge("first_week", "2026-11-04"), badge("checkins_7", THURSDAY, true)], null)).toMatchObject({ badge: { id: "checkins_7" }, seen: ["first_week", "checkins_7"] });
  });

  it("still celebrates one earned while the app was closed", () => {
    expect(newBadge([badge("first_week", "2026-11-04")], []).badge?.id).toBe("first_week");
  });

  it("comes up once per badge and person, however often the app opens", async () => {
    const phone = store();
    const both = [badge("first_week", THURSDAY, true), badge("checkins_7", THURSDAY, true)];
    const asked = await Promise.all([1, 2, 3].map(() => takeNewBadge(phone, "ama", both)));
    expect(asked.map((one) => one?.id)).toEqual(["first_week", "checkins_7", undefined]);
    expect(await takeNewBadge(store(phone.kept), "ama", both)).toBeNull();
    expect((await takeNewBadge(phone, "kofi", both))?.id).toBe("first_week");
  });

  it("waits for another time when the phone can't keep it", async () => {
    const full = { getItemAsync: async () => null, setItemAsync: vi.fn().mockRejectedValueOnce(new Error("no room")) };
    expect(await takeNewBadge(full, "ama", [badge("first_week", THURSDAY, true)])).toBeNull();
    expect((await takeNewBadge(full, "ama", [badge("first_week", THURSDAY, true)]))?.id).toBe("first_week");
  });
});
