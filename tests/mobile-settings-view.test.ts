import { describe, expect, it } from "vitest";

import { frequencyOf, SETTINGS_FREQUENCIES } from "@/lib/reminders/frequency";
import { appSettings } from "@/lib/web/app-settings";

import { checkinFrequency, checkinTimes, clock } from "../apps/mobile/src/lib/settings-view";

const account = {
  preferredName: "Ama", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise" as const, financialGoals: "",
  telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: false, eveningEnabled: true,
  morningTime: "07:30", commuteTime: "13:00", eveningTime: "19:00",
};
const flags = { budgetAlerts: true, newsEmails: true, milestones: true };

describe("the app's Settings", () => {
  it("names how often check-ins come as the web's Settings does, for every mix of check-ins", () => {
    for (const morning of [false, true]) for (const commute of [false, true]) for (const evening of [false, true]) {
      const settings = appSettings({ ...account, morningEnabled: morning, commuteEnabled: commute, eveningEnabled: evening }, { email: null, hasPassword: false }, flags);
      const web = SETTINGS_FREQUENCIES.find((item) => item.value === frequencyOf({ morning, commute, evening }))?.label;
      expect(checkinFrequency(settings.checkins)).toBe(web);
    }
  });

  it("lists the check-ins that are on with their times, the commute one as Afternoon", () => {
    const settings = appSettings({ ...account, commuteEnabled: true }, { email: "ama@example.com", hasPassword: true }, flags);
    expect(checkinTimes(settings.checkins)).toEqual([
      { slot: "morning", label: "Morning", time: "07:30" }, { slot: "commute", label: "Afternoon", time: "13:00" }, { slot: "evening", label: "Evening", time: "19:00" },
    ]);
  });

  it.each([["00:05", "12:05 AM"], ["09:00", "9:00 AM"], ["12:00", "12:00 PM"], ["23:59", "11:59 PM"]])("writes %s as %s", (time, shown) => {
    expect(clock(time)).toBe(shown);
  });
});
