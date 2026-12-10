import { addDays, startOfWeek } from "@/lib/finance/dates";

export const WEEKLY_GOAL = 3;
export const DAYS_IN_WEEK = 7;

export type BadgeId = "first_week" | "checkins_7" | "streak_4";

export type Badge = {
  id: BadgeId;
  name: string;
  earnedOn: string | null;
  progress: number;
  target: number;
  isNew: boolean;
};

export type StreakChip = { text: string; tone: "accent" | "muted" } | null;

export type Milestones = {
  today: string;
  week: { date: string; done: boolean }[];
  daysThisWeek: number;
  goalReached: boolean;
  streak: number;
  best: number;
  totalDays: number;
  badges: Badge[];
  chip: StreakChip;
};

const NAMES: Record<BadgeId, string> = { first_week: "First Week", checkins_7: "7 Check-ins", streak_4: "4 Weeks in a Row" };

const weeks = (n: number) => `${n} ${n === 1 ? "week" : "weeks"}`;

export function milestonesFor(checkedIn: readonly string[], today: string): Milestones {
  const days = [...new Set(checkedIn)].filter((day) => day <= today).sort();
  const thisWeek = startOfWeek(today);
  const week = Array.from({ length: 7 }, (_, index) => addDays(thisWeek, index)).map((date) => ({ date, done: days.includes(date) }));
  const daysThisWeek = week.filter((day) => day.done).length;
  const goalReached = daysThisWeek >= WEEKLY_GOAL;

  const byWeek = new Map<string, string[]>();
  for (const day of days) byWeek.set(startOfWeek(day), [...(byWeek.get(startOfWeek(day)) ?? []), day]);
  const firstWeek = days.length ? startOfWeek(days[0]) : thisWeek;
  const allWeeks: string[] = [];
  for (let start = firstWeek; start <= thisWeek; start = addDays(start, 7)) allWeeks.push(start);

  let run = 0;
  let best = 0;
  let streakEarnedOn: string | null = null;
  let firstGoalOn: string | null = null;
  for (const start of allWeeks) {
    const inWeek = byWeek.get(start) ?? [];
    if (inWeek.length >= WEEKLY_GOAL) {
      run += 1;
      firstGoalOn ??= inWeek[WEEKLY_GOAL - 1];
      if (run === 4) streakEarnedOn ??= inWeek[WEEKLY_GOAL - 1];
    } else if (start !== thisWeek) {
      run = 0;
    }
    best = Math.max(best, run);
  }
  const streak = run;

  const earned = (id: BadgeId, earnedOn: string | null, progress: number, target: number): Badge => ({
    id, name: NAMES[id], earnedOn, progress: earnedOn ? target : Math.min(progress, target), target, isNew: !!earnedOn && earnedOn >= thisWeek,
  });
  const badges = [
    earned("first_week", firstGoalOn, daysThisWeek, WEEKLY_GOAL),
    earned("checkins_7", days[6] ?? null, days.length, 7),
    earned("streak_4", streakEarnedOn, streak, 4),
  ];

  const chip: StreakChip = streak > 0
    ? { text: `${weeks(streak)} in a row`, tone: "accent" }
    : best > 0 ? { text: `Best: ${weeks(best)}`, tone: "muted" } : null;

  return { today, week, daysThisWeek, goalReached, streak, best, totalDays: days.length, badges, chip };
}

export type MilestoneNote =
  | { kind: "week"; done: string[]; title: string; sub: string; chip: StreakChip }
  | { kind: "goal"; badge: BadgeId | null; title: string; sub: string; streak: number };

const MORE = ["", "One more", "Two more", "Three more"];

export function noteForToday(milestones: Milestones): MilestoneNote | null {
  const { today, daysThisWeek, streak, best } = milestones;
  const newBadge = milestones.badges.find((badge) => badge.earnedOn === today) ?? null;
  if (daysThisWeek === WEEKLY_GOAL) {
    const sub = newBadge?.id === "first_week"
      ? "You earned your first badge: First Week."
      : newBadge ? `You earned a badge: ${newBadge.name}.`
      : streak > 1 ? `That’s ${weeks(streak)} in a row.` : "A new streak starts here.";
    return { kind: "goal", badge: newBadge?.id ?? null, title: "Weekly goal reached", sub, streak };
  }
  if (daysThisWeek < WEEKLY_GOAL) {
    const more = MORE[WEEKLY_GOAL - daysThisWeek];
    const sub = streak > 0 ? `${more} to keep your streak going.`
      : best > 0 ? `${more} to start a new streak.`
      : `${more} to reach your weekly goal.`;
    return {
      kind: "week",
      done: milestones.week.filter((day) => day.done).map((day) => day.date),
      title: `${daysThisWeek} of ${DAYS_IN_WEEK} days this week`,
      sub,
      chip: milestones.chip,
    };
  }
  if (newBadge) return { kind: "goal", badge: newBadge.id, title: "New badge", sub: `You earned ${newBadge.name}.`, streak };
  return null;
}
