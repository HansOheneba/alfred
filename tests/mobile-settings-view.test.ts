import { describe, expect, it } from "vitest";

import { frequencyOf as webFrequencyOf } from "@/lib/reminders/frequency";
import { appSettings } from "@/lib/web/app-settings";

import { alertRows, alertsValue, applyChange, checkinsValue, checkinTimes, clockText, frequencyOf, loggingValue, openingPath, timeChoice, zoneName } from "../apps/mobile/src/lib/settings-view";

const account = {
  preferredName: "Ama", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise" as const, financialGoals: "",
  telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: false, eveningEnabled: true,
  morningTime: "07:30", commuteTime: "13:00", eveningTime: "19:00",
};
const flags = { budgetAlerts: true, newsEmails: true, milestones: true };

describe("the app's Settings", () => {
  it("names how often check-ins come as the web's Settings does, for every mix of check-ins", () => {
    for (const morning of [false, true]) for (const commute of [false, true]) for (const evening of [false, true]) {
      expect(frequencyOf({ morning, commute, evening })).toBe(webFrequencyOf({ morning, commute, evening }));
    }
  });

  it("lists the check-ins that are on with their times, the commute one as Afternoon", () => {
    const settings = appSettings({ ...account, commuteEnabled: true }, { email: "ama@example.com", hasPassword: true }, flags);
    expect(checkinTimes(settings.checkins)).toEqual([
      { slot: "morning", label: "Morning", time: "07:30" }, { slot: "commute", label: "Afternoon", time: "13:00" }, { slot: "evening", label: "Evening", time: "19:00" },
    ]);
  });

  it("sums up check-ins for their row: how many a day, the time of a single one, or Off", () => {
    const row = (on: Partial<typeof account>) => checkinsValue(appSettings({ ...account, ...on }, { email: "ama@example.com", hasPassword: true }, flags).checkins, "en-GB");
    expect(row({ commuteEnabled: true })).toBe("3 a day");
    expect(row({})).toBe("2 a day");
    expect(row({ morningEnabled: false })).toBe("19:00");
    expect(row({ morningEnabled: false, eveningEnabled: false })).toBe("Off");
  });

  it("offers a check-in only its own part of the day, and any hour when there is one a day", () => {
    const { checkins } = appSettings({ ...account, commuteEnabled: true }, { email: "ama@example.com", hasPassword: true }, flags);
    expect(timeChoice(checkins, "morning")).toEqual({ slot: "morning", title: "Morning check-in", hint: "Any time before noon", range: { from: 0, to: 719 }, others: [13 * 60, 19 * 60] });
    const once = timeChoice({ ...checkins, morning: { on: false, time: "07:30" }, commute: { on: false, time: "13:00" } }, "evening");
    expect(once).toMatchObject({ title: "Your check-in", hint: "Any time of day", range: { from: 0, to: 1439 }, others: [] });
  });

  it("writes times and time zones the way people say them", () => {
    const plain = (time: string) => clockText(time, "en-US").replace(/\s/g, " ");
    expect([plain("08:00"), plain("00:05"), plain("13:30")]).toEqual(["8:00 AM", "12:05 AM", "1:30 PM"]);
    expect(clockText("13:30", "en-GB")).toBe("13:30");
    expect([zoneName("Africa/Accra"), zoneName("America/New_York"), zoneName("America/Argentina/Buenos_Aires"), zoneName("UTC")]).toEqual(["Accra time", "New York time", "Buenos Aires time", "UTC"]);
  });

  it("shows a change before it is saved", () => {
    const settings = appSettings(account, { email: "ama@example.com", hasPassword: true }, flags);
    expect(applyChange(settings, { kind: "switch", key: "milestones", on: false }).milestones).toBe(false);
    expect(applyChange(settings, { kind: "patch", patch: { currency: "USD" } })).toEqual({ ...settings, currency: "USD" });
  });

  it("holds budget alerts back while this iPhone can't show them, and keeps the choice", () => {
    for (const phone of ["off", "blocked"] as const) {
      expect(alertRows(flags, phone)[0]).toMatchObject({ on: false, disabled: true, detail: "Needs notifications on this iPhone" });
      expect(alertRows(flags, phone).slice(1).every((row) => row.on && !row.disabled)).toBe(true);
      expect(alertsValue(flags, phone)).toBe("Off");
    }
    expect(alertRows(flags, "allowed")[0]).toMatchObject({ on: true, disabled: false });
    expect(alertRows(flags, null)[0]).toMatchObject({ on: true, disabled: false });
    expect(alertsValue({ budgetAlerts: false, newsEmails: false, milestones: false }, null)).toBe("Off");
  });

  it("opens on the chosen screen from the icon, and leaves links alone", () => {
    for (const root of ["/", "", "alfred://", "alfred:///"]) {
      expect(openingPath(root, "dashboard")).toBe("/dashboard");
      expect(openingPath(root, "chat")).toBe(root);
    }
    expect(openingPath("alfred:///budgets", "dashboard")).toBe("alfred:///budgets");
    expect(openingPath("/activity", "dashboard")).toBe("/activity");
  });

  it("says when automated logging needs a hand", () => {
    expect(loggingValue({ kind: "on", payment: null })).toBe("On");
    expect(loggingValue({ kind: "needs_ai", texts: 2 })).toBe("Waiting");
    expect(loggingValue({ kind: "problem", fix: "reconnect" })).toBe("Needs a fix");
    expect(loggingValue({ kind: "unfit", on: true })).toBe("On");
    expect(loggingValue({ kind: "unfit", on: false })).toBeNull();
  });
});
