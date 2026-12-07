import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/app/settings/actions", () => ({ setHomeScreen: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));
vi.mock("@/app/components/app-shell", () => ({ useAppearanceChoice: () => ["system", vi.fn()] }));
// Server rendering never asks the browser; the hook reports "not known yet" until it has.
vi.mock("@/app/settings/device-notifications", () => ({ useDeviceNotifications: () => ({ on: false, checked: false, busy: true, error: "", toggle: vi.fn() }) }));

import { googleFirstName } from "@/lib/onboarding/first-name";
import { onboardingAnswersSchema } from "@/lib/onboarding/answers";
import { NotificationsPage, SettingsScreen, notificationsStatus } from "@/app/settings/settings-screen";
import type { AccountSettings } from "@/lib/accounts/settings-store";

const account = (change: Partial<AccountSettings> = {}): AccountSettings => ({
  preferredName: "Ama Mensah", currency: "PLN", timezone: "Europe/Warsaw", communicationPreference: "concise", financialGoals: "",
  telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true,
  morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00", ...change,
} as AccountSettings);

const screen = (change: Partial<AccountSettings> = {}, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(SettingsScreen, { initial: account(change), email: "ama@example.com", hasPassword: true, home: "chat", ...extra }));

describe("the name step in onboarding", () => {
  it("prefills a Google sign-up's first name", () => {
    expect(googleFirstName({ provider: "google" }, { full_name: "Mitch Ivan", name: "Mitch Ivan" })).toBe("Mitch");
    expect(googleFirstName({ provider: "email", providers: ["email", "google"] }, { given_name: "Kofi" })).toBe("Kofi");
  });

  it("prefills nothing for other sign-ups or a missing name", () => {
    expect(googleFirstName({ provider: "email" }, { full_name: "Mitch Ivan" })).toBe("");
    expect(googleFirstName({ provider: "google" }, {})).toBe("");
    expect(googleFirstName({ provider: "google" }, { name: "someone@example.com" })).toBe("");
    expect(googleFirstName(undefined, undefined)).toBe("");
  });

  it("requires a name: no empty skip, and none left out", () => {
    const base = { incomeBracket: "2k_5k", incomeAmount: null, moneyPlaces: ["cash"], investChoice: "no", budgets: [], checkIns: { morning: { enabled: true, time: "08:00" }, afternoon: { enabled: true, time: "13:00" }, evening: { enabled: true, time: "19:00" } } };
    expect(onboardingAnswersSchema.parse({ ...base, preferredName: " Mitch " }).preferredName).toBe("Mitch");
    expect(onboardingAnswersSchema.safeParse({ ...base, preferredName: "" }).success).toBe(false);
    expect(onboardingAnswersSchema.safeParse({ ...base, preferredName: "   " }).success).toBe(false);
    expect(onboardingAnswersSchema.safeParse(base).success).toBe(false);
    expect(onboardingAnswersSchema.safeParse({ ...base, preferredName: "x".repeat(81) }).success).toBe(false);
  });
});

describe("the Settings profile card", () => {
  it("shows their name over their email, with no extra heading", () => {
    const html = screen();
    expect(html).toContain("<b>Ama Mensah</b>");
    expect(html).toContain("ama@example.com");
    expect(html).not.toContain("<h2>Your profile</h2>");
  });

  it("asks for a name when there isn't one", () => {
    const html = screen({ preferredName: "  " });
    expect(html).toContain("<b>Add your name</b>");
    expect(html).toContain("profile unnamed");
  });
});

describe("the Settings rows", () => {
  it("has one Notifications row instead of Reminders, Budget alerts and a switch", () => {
    const html = screen();
    expect(html).toContain(">Notifications<");
    expect(html).not.toContain(">Reminders<");
    expect(html).not.toContain(">Budget alerts<");
    expect(html).not.toContain('role="switch"');
  });

  it("calls it Start screen, named Alfred like the tab", () => {
    const html = screen();
    expect(html).toContain(">Start screen<");
    expect(html).toContain('<span class="value">Alfred</span>');
    expect(html).not.toContain("Open to");
  });

  it("keeps the Settings list free of red rows", () => {
    const html = screen();
    expect(html).toMatch(/<button type="submit" class="row">/);
    expect(html).not.toContain("danger");
    expect(html).not.toContain("tile-lg");
  });

  it("has no Telegram row, even for someone already linked", () => {
    expect(screen()).not.toContain("Telegram");
    expect(screen({ telegramUserId: "12345" })).not.toContain("Telegram");
  });
});

describe("notifications", () => {
  it("the row says On or Off from this device, and nothing until that's known", () => {
    expect(notificationsStatus({ on: true, checked: true })).toBe("On");
    expect(notificationsStatus({ on: false, checked: true })).toBe("Off");
    expect(notificationsStatus({ on: false, checked: false })).toBeUndefined();
    expect(screen({}, { previewDevice: true })).toContain('<span class="value">On</span>');
    expect(screen({}, { previewDevice: false })).toContain('<span class="value">Off</span>');
  });

  const page = (on: boolean, budgetAlerts = true) => renderToStaticMarkup(createElement(NotificationsPage, {
    device: { on, checked: true, busy: false, error: "", toggle: vi.fn() },
    settings: account(), budgetAlerts, alertsError: "",
    onBack: vi.fn(), onBudgetAlerts: vi.fn(), onSave: vi.fn(),
  }));
  const switchFor = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-labelledby="${label}"[^>]*>`))?.[0] ?? "";

  it("with the device off, greys out everything else and says why", () => {
    const html = page(false);
    expect(html).toContain("Allow notifications on this device");
    expect(html).toContain("Turn on notifications to get reminders and budget alerts.");
    expect(html).toContain('class="options off"');
    expect(switchFor(html, "device-notifications-label")).not.toContain("disabled");
    expect(switchFor(html, "budget-alerts-label")).toContain("disabled");
    expect(html.match(/role="radio"[^>]*disabled/g)).toHaveLength(3);
    expect(html.match(/type="time"[^>]*disabled/g)).toHaveLength(3);
  });

  it("never shows budget alerts on while nothing can reach the device", () => {
    expect(switchFor(page(false, true), "budget-alerts-label")).toContain('aria-checked="false"');
    expect(switchFor(page(true, true), "budget-alerts-label")).toContain('aria-checked="true"');
    expect(switchFor(page(true, false), "budget-alerts-label")).toContain('aria-checked="false"');
  });

  it("with the device on, everything works and there's no note", () => {
    const html = page(true);
    expect(html).not.toContain("Turn on notifications");
    expect(html).toContain('class="options"');
    expect(switchFor(html, "budget-alerts-label")).not.toContain("disabled");
  });
});

describe("Automated logging in Settings", () => {
  const alfredCard = (html: string) => html.slice(html.indexOf('aria-label="Alfred"'), html.indexOf('aria-label="App"'));

  it("an iPhone gets the row first in the Alfred card", () => {
    const card = alfredCard(screen({}, { automatedLogging: { status: "not_set_up" } }));
    expect(card.indexOf("Automated logging")).toBeLessThan(card.indexOf("Notifications"));
    expect(card).toContain("Not set up");
  });

  it("says On once texts reach Alfred", () => {
    const card = alfredCard(screen({}, { automatedLogging: { status: "on", lastText: null } }));
    expect(card).toContain(">On<");
    expect(card).not.toContain("Not set up");
  });

  it("other devices don't get it", () => {
    expect(screen()).not.toContain("Automated logging");
  });
});

describe("Check-ins in Settings › Notifications", () => {
  const page = (change: Partial<AccountSettings>) => renderToStaticMarkup(createElement(NotificationsPage, {
    device: { on: true, checked: true, busy: false, error: "", toggle: async () => {} },
    settings: account(change), budgetAlerts: true, alertsError: "",
    onBack: () => {}, onBudgetAlerts: () => {}, onSave: async () => "",
  }));
  const radios = (html: string) => [...html.matchAll(/role="radio" aria-checked="(true|false)"[^>]*>.*?<span class="label">([^<]+)<\/span>/g)].map((match) => [match[2], match[1]]);
  const rows = (html: string) => [...html.matchAll(/<li class="row check-in">.*?<span class="label">([^<]+)<\/span>.*?<span>([^<]+)<\/span>/g)].map((match) => [match[1], match[2]]);

  it("is one group: three choices, then a time for each check-in that comes", () => {
    const html = page({});
    expect(html.match(/<h2>Check-ins<\/h2>/g)).toHaveLength(1);
    expect(html).not.toContain("Reminder strength");
    expect(radios(html)).toEqual([["Once a day", "false"], ["Three times a day", "true"], ["Off", "false"]]);
    expect(html).not.toContain("lockprev");
    expect(rows(html)).toEqual([["Morning", "8:00 AM"], ["Afternoon", "1:00 PM"], ["Evening", "7:00 PM"]]);
    expect(html.indexOf("Three times a day")).toBeLessThan(html.indexOf('class="row check-in"'));
  });

  it("shows only the evening check-in once a day, with no switches on the rows", () => {
    const html = page({ morningEnabled: false, commuteEnabled: false, eveningEnabled: true, eveningTime: "20:30" });
    expect(radios(html)).toEqual([["Once a day", "true"], ["Three times a day", "false"], ["Off", "false"]]);
    expect(rows(html)).toEqual([["Evening", "8:30 PM"]]);
    expect(html).not.toMatch(/check-in"[^>]*>(?:(?!<\/li>).)*role="switch"/);
  });

  it("once a day at 1 PM is the afternoon check-in, by name", () => {
    expect(rows(page({ morningEnabled: false, commuteEnabled: true, eveningEnabled: false, commuteTime: "13:00" }))).toEqual([["Afternoon", "1:00 PM"]]);
  });

  it("Off shows no check-in times", () => {
    const html = page({ morningEnabled: false, commuteEnabled: false, eveningEnabled: false });
    expect(radios(html)).toEqual([["Once a day", "false"], ["Three times a day", "false"], ["Off", "true"]]);
    expect(rows(html)).toEqual([]);
  });

  it("reads any other mix as once a day", () => {
    expect(radios(page({ morningEnabled: true, commuteEnabled: false, eveningEnabled: true }))[0]).toEqual(["Once a day", "true"]);
  });
});

describe("check-in frequency", () => {
  it("names the part of the day from the time", async () => {
    const { slotForTime, flagsFor, frequencyOf } = await import("@/lib/reminders/frequency");
    expect(["06:00", "11:59", "12:00", "13:00", "16:59", "17:00", "21:00"].map(slotForTime)).toEqual(["morning", "morning", "commute", "commute", "commute", "evening", "evening"]);
    expect(frequencyOf(flagsFor("off"))).toBe("off");
    expect(frequencyOf(flagsFor("once"))).toBe("once");
    expect(frequencyOf(flagsFor("three"))).toBe("three");
  });
});

describe("picking a check-in time", () => {
  const base = { morningEnabled: false, commuteEnabled: false, eveningEnabled: true, morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00" };
  it("once a day at 1 PM becomes the afternoon check-in", async () => {
    const { pickCheckinTime } = await import("@/lib/reminders/frequency");
    expect(pickCheckinTime(base, "evening", "13:30")).toEqual({ ...base, eveningEnabled: false, commuteEnabled: true, commuteTime: "13:30" });
    expect(pickCheckinTime(base, "evening", "07:15")).toMatchObject({ morningEnabled: true, commuteEnabled: false, eveningEnabled: false, morningTime: "07:15" });
  });
  it("three a day keeps each time inside its part of the day", async () => {
    const { pickCheckinTime } = await import("@/lib/reminders/frequency");
    const three = { ...base, morningEnabled: true, commuteEnabled: true };
    expect(pickCheckinTime(three, "commute", "18:00")).toEqual({ ...three, commuteTime: "16:59" });
  });
});
