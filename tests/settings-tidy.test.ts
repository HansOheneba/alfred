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
  renderToStaticMarkup(createElement(SettingsScreen, { initial: account(change), email: "ama@example.com", hasPassword: true, strength: "gentle", home: "chat", ...extra }));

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
    const base = { incomeBracket: "2k_5k", incomeAmount: null, moneyPlaces: ["cash"], investChoice: "no", budgets: [], checkIns: { morning: { enabled: true, time: "08:00" }, afternoon: { enabled: true, time: "13:00" }, evening: { enabled: true, time: "19:00" } }, reminderStrength: "gentle" };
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

  it("keeps Log out neutral and only Delete my data red", () => {
    const html = screen();
    expect(html).toMatch(/<button type="submit" class="row">/);
    expect(html).toContain('class="row danger"');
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
    settings: account(), strength: "persistent", budgetAlerts, alertsError: "",
    onBack: vi.fn(), onStrength: vi.fn(), onBudgetAlerts: vi.fn(), onSave: vi.fn(),
  }));
  const switchFor = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-labelledby="${label}"[^>]*>`))?.[0] ?? "";

  it("with the device off, greys out everything else and says why", () => {
    const html = page(false);
    expect(html).toContain("Allow notifications on this device");
    expect(html).toContain("Turn on notifications to get reminders and budget alerts.");
    expect(html).toContain('class="options off"');
    expect(switchFor(html, "device-notifications-label")).not.toContain("disabled");
    for (const label of ["budget-alerts-label", "morning-label", "afternoon-label", "evening-label"]) expect(switchFor(html, label)).toContain("disabled");
    expect(html.match(/role="radio"[^>]*disabled/g)).toHaveLength(3);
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

  it("an iPhone gets the row first in the Alfred card, opening the setup", () => {
    const card = alfredCard(screen({}, { automatedLogging: "not_set_up" }));
    expect(card.indexOf("Automated logging")).toBeLessThan(card.indexOf("Notifications"));
    expect(card).toContain('href="/onboarding/texts"');
    expect(card).toContain("Not set up");
  });

  it("says On once texts reach Alfred", () => {
    const card = alfredCard(screen({}, { automatedLogging: "on" }));
    expect(card).toContain(">On<");
    expect(card).not.toContain("Not set up");
  });

  it("other devices don't get it", () => {
    expect(screen()).not.toContain("Automated logging");
  });
});
