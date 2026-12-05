import { describe, expect, it } from "vitest";
import { milestonesFor, noteForToday } from "@/lib/milestones/progress";

// Week of Mon 16 Nov 2026. Earlier weeks start 9 Nov, 2 Nov, 26 Oct, 19 Oct.
const goalWeek = (monday: string) => {
  const [y, m, d] = monday.split("-").map(Number);
  return [0, 2, 4].map((offset) => new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10));
};

describe("milestonesFor", () => {
  it("counts this week's stamps and starts with nothing earned", () => {
    const m = milestonesFor(["2026-11-16", "2026-11-18"], "2026-11-18");
    expect(m.daysThisWeek).toBe(2);
    expect(m.week.map((day) => day.done)).toEqual([true, false, true, false, false, false, false]);
    expect(m.goalReached).toBe(false);
    expect(m.streak).toBe(0);
    expect(m.chip).toBeNull();
    expect(m.badges.find((b) => b.id === "first_week")).toMatchObject({ earnedOn: null, progress: 2, target: 3 });
  });

  it("counts a day once, and ignores days after today", () => {
    const m = milestonesFor(["2026-11-16", "2026-11-16", "2026-11-20"], "2026-11-18");
    expect(m.daysThisWeek).toBe(1);
    expect(m.totalDays).toBe(1);
  });

  it("earns First Week on the third day and marks it new this week", () => {
    const m = milestonesFor(goalWeek("2026-11-16"), "2026-11-20");
    expect(m.goalReached).toBe(true);
    expect(m.streak).toBe(1);
    expect(m.badges[0]).toMatchObject({ id: "first_week", earnedOn: "2026-11-20", isNew: true });
    expect(m.chip).toEqual({ text: "1 week in a row", tone: "accent" });
  });

  it("keeps last week's streak while this week is still short", () => {
    const m = milestonesFor([...goalWeek("2026-11-09"), "2026-11-16"], "2026-11-17");
    expect(m.streak).toBe(1);
    expect(m.badges[0].isNew).toBe(false);
  });

  it("ends the streak after a missed week but keeps badges and the best streak", () => {
    const days = [...goalWeek("2026-10-19"), ...goalWeek("2026-10-26"), ...goalWeek("2026-11-02"), "2026-11-16"];
    const m = milestonesFor(days, "2026-11-16");
    expect(m.streak).toBe(0);
    expect(m.best).toBe(3);
    expect(m.chip).toEqual({ text: "Best: 3 weeks", tone: "muted" });
    expect(m.badges.find((b) => b.id === "checkins_7")?.earnedOn).toBe("2026-11-02");
    expect(m.badges.find((b) => b.id === "streak_4")).toMatchObject({ earnedOn: null, progress: 0 });
  });

  it("never treats a short first week as a miss", () => {
    const m = milestonesFor(["2026-11-14", ...goalWeek("2026-11-16")], "2026-11-20");
    expect(m.streak).toBe(1);
  });

  it("earns 4 Weeks in a Row on the goal day of the fourth week", () => {
    const days = ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"].flatMap(goalWeek);
    const m = milestonesFor(days, "2026-11-13");
    expect(m.streak).toBe(4);
    expect(m.badges.find((b) => b.id === "streak_4")?.earnedOn).toBe("2026-11-13");
  });
});

describe("noteForToday", () => {
  it("shows progress on days one and two", () => {
    expect(noteForToday(milestonesFor(["2026-11-16"], "2026-11-16"))).toMatchObject({
      kind: "week", title: "1 of 3 days this week", sub: "Two more to reach your weekly goal.", done: ["2026-11-16"],
    });
    const withStreak = noteForToday(milestonesFor([...goalWeek("2026-11-09"), "2026-11-16", "2026-11-18"], "2026-11-18"));
    expect(withStreak).toMatchObject({ title: "2 of 3 days this week", sub: "One more to keep your streak going." });
  });

  it("asks for a new streak after a miss", () => {
    const note = noteForToday(milestonesFor([...goalWeek("2026-11-02"), "2026-11-16"], "2026-11-16"));
    expect(note).toMatchObject({ sub: "Two more to start a new streak.", chip: { text: "Best: 1 week", tone: "muted" } });
  });

  it("celebrates the goal, naming the first badge in week one", () => {
    expect(noteForToday(milestonesFor(goalWeek("2026-11-16"), "2026-11-20"))).toEqual({
      kind: "goal", badge: "first_week", title: "Weekly goal reached", sub: "You earned your first badge: First Week.", streak: 1,
    });
    const second = noteForToday(milestonesFor([...goalWeek("2026-11-09"), ...goalWeek("2026-11-16")], "2026-11-20"));
    expect(second).toMatchObject({ badge: null, sub: "That’s 2 weeks in a row." });
  });

  it("stays quiet after the goal unless a badge is earned", () => {
    expect(noteForToday(milestonesFor([...goalWeek("2026-11-16"), "2026-11-21"], "2026-11-21"))).toBeNull();
    const seventh = [...goalWeek("2026-11-09"), ...goalWeek("2026-11-16"), "2026-11-21"];
    expect(noteForToday(milestonesFor(seventh, "2026-11-21"))).toMatchObject({ kind: "goal", badge: "checkins_7", title: "New badge" });
  });
});
