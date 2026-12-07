import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { fitMinute, fitTime, minuteFits, SLOT_RANGE } from "@/lib/reminders/slot-range";

// Morning is 12:00 AM–11:59 AM, afternoon 12 PM–4:59 PM, evening 5 PM–11:59 PM, always.
describe("check-in time ranges", () => {
  it("knows each range", () => {
    expect(SLOT_RANGE.morning).toEqual({ from: 0, to: 719 });
    expect(SLOT_RANGE.commute).toEqual({ from: 720, to: 1019 });
    expect(SLOT_RANGE.evening).toEqual({ from: 1020, to: 1439 });
    expect(minuteFits("commute", 510)).toBe(false);
    expect(minuteFits("commute", 780)).toBe(true);
    expect(minuteFits("evening", 990)).toBe(false);
  });

  it("moves a time outside its range to the nearest end", () => {
    expect(fitMinute("commute", 510)).toBe(720);
    expect(fitMinute("commute", 1100)).toBe(1019);
    expect(fitMinute("morning", 800)).toBe(719);
    expect(fitMinute("evening", 600)).toBe(1020);
    expect(fitTime("commute", "08:30")).toBe("12:00");
    expect(fitTime("evening", "19:00")).toBe("19:00");
  });

  it("an afternoon check-in saved at 8:30 goes out in the afternoon", async () => {
    const { checkinOwnerForTest } = await import("@/lib/reminders/checkin-delivery");
    const owner = checkinOwnerForTest({ morning_minute: 570, commute_minute: 510, evening_minute: 1200 });
    expect(owner.slots.map((s) => s.minute)).toEqual([570, 720, 1200]);
  });

  it("Settings shows and saves only times inside each range", async () => {
    const { formatSlotMinute, slotMinutes } = await import("@/lib/accounts/settings-store");
    expect(formatSlotMinute("commute", 510)).toBe("12:00");
    expect(slotMinutes({ morningTime: "09:30", commuteTime: "08:30", eveningTime: "20:00" })).toBeNull();
    expect(slotMinutes({ morningTime: "09:30", commuteTime: "13:00", eveningTime: "20:00" })).toEqual({ morning: 570, commute: 780, evening: 1200 });
  });

  it("every time picker keeps to its range", async () => {
    for (const file of ["../app/onboarding/screens.tsx", "../app/settings/settings-screen.tsx", "../app/settings/settings-view.tsx"]) {
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      expect(source, file).toMatch(/fitTime\(|pickCheckinTime\(/);
    }
  });
});

describe("changing a check-in time in chat", () => {
  it("refuses a time outside its part of the day", async () => {
    const { handlePreferenceManagement } = await import("@/lib/accounts/preference-management");
    const store = { readReminders: async () => ({ timezone: "Africa/Accra", values: {} }) };
    const reply = await handlePreferenceManagement(
      { type: "update_reminder_settings", changes: { commuteTime: "08:30" } } as never,
      { preferences: store, profile: { profileId: "x" }, updateId: 1 } as never,
    );
    expect(reply).toMatchObject({ kind: "text", text: "The afternoon check-in can be from 12 PM to 4:59 PM. Nothing was changed." });
  });
});
