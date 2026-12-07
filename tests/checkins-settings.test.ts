import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

type Setter<T> = (next: T | ((value: T) => T)) => void;
type HookState = { state<T>(initial: T | (() => T)): [T, Setter<T>] };
const hooks = vi.hoisted(() => ({ current: null as HookState | null }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return { ...react, useState: <T>(initial: T | (() => T)) => (hooks.current ? hooks.current.state(initial) : react.useState(initial)) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/app/settings/actions", () => ({ setHomeScreen: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));
vi.mock("@/app/components/app-shell", () => ({ useAppearanceChoice: () => ["system", vi.fn()] }));

import { RemindersScreen } from "@/app/onboarding/screens";
import { NotificationsPage } from "@/app/settings/settings-screen";
import type { AccountSettings } from "@/lib/accounts/settings-store";

type Element = ReactElement<Record<string, unknown>>;
const nodes = (node: ReactNode): Element[] => {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...nodes(node.props.children as ReactNode)];
};
const text = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return isValidElement<Record<string, unknown>>(node) ? text(node.props.children as ReactNode) : "";
};

// A synthetic person with all three check-ins on.
const settings = {
  preferredName: "Ama", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise", financialGoals: "",
  telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true,
  morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00",
} as AccountSettings;

/** Notifications, with React state kept here so a pick can be followed by what the page shows next. */
class Page implements HookState {
  private values: unknown[] = [];
  private index = 0;
  value!: ReactNode;
  constructor(readonly onSave: (change: Partial<AccountSettings>) => Promise<string>) {}
  state<T>(initial: T | (() => T)): [T, Setter<T>] {
    const index = this.index++;
    if (!(index in this.values)) this.values[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [this.values[index] as T, (next) => { this.values[index] = typeof next === "function" ? (next as (old: T) => T)(this.values[index] as T) : next; }];
  }
  render() {
    this.index = 0;
    hooks.current = this;
    try {
      this.value = NotificationsPage({ device: { on: true, checked: true, busy: false, error: "", toggle: async () => {} }, settings, budgetAlerts: true, alertsError: "", onBack: () => {}, onBudgetAlerts: () => {}, onSave: this.onSave });
    } finally { hooks.current = null; }
    return this;
  }
  get choices() { return nodes(this.value).find((node) => typeof node.type === "function" && node.type.name === "Radios")!.props; }
  get rows() { return nodes(this.value).filter((node) => node.props.className === "row check-in").map((row) => text(nodes(row.props.children as ReactNode).find((node) => node.props.className === "label"))); }
  async pick(value: string) { (this.choices.onPick as (value: string) => Promise<void> | void)(value); await new Promise((done) => setTimeout(done, 0)); return this.render(); }
}

afterEach(() => { hooks.current = null; });

describe("picking how often check-ins come", () => {
  it("Once a day leaves only the evening check-in on, and the list shows just Evening", async () => {
    const onSave = vi.fn<(change: Partial<AccountSettings>) => Promise<string>>(async () => "");
    const page = new Page(onSave).render();
    expect(page.choices.value).toBe("three");
    expect(page.rows).toEqual(["Morning", "Afternoon", "Evening"]);

    await page.pick("once");
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0]).toMatchObject({ morningEnabled: false, commuteEnabled: false, eveningEnabled: true, morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00" });
    expect(page.choices.value).toBe("once");
    expect(page.rows).toEqual(["Evening"]);

    await page.pick("three");
    expect(onSave.mock.calls[1][0]).toMatchObject({ morningEnabled: true, commuteEnabled: true, eveningEnabled: true });
    expect(page.rows).toEqual(["Morning", "Afternoon", "Evening"]);
  });

  it("goes back to what it was when the save fails", async () => {
    const page = new Page(async () => "Couldn’t save").render();
    await page.pick("once");
    expect(page.choices.value).toBe("three");
    expect(page.rows).toEqual(["Morning", "Afternoon", "Evening"]);
    expect(nodes(page.value).some((node) => typeof node.type === "function" && node.type.name === "Problem" && node.props.text === "Couldn’t save")).toBe(true);
  });
});

describe("the onboarding check-ins choice", () => {
  it("offers Once a day and Three times a day, with the picture of one check-in", () => {
    const html = renderToStaticMarkup(createElement(RemindersScreen, { active: true, frequency: "three", onFrequency: () => {}, saving: false, error: "", onFinish: () => {} }));
    const choices = [...html.matchAll(/role="radio" aria-checked="(true|false)"[^>]*>.*?<span class="n">([^<]+)<\/span>/g)].map((match) => [match[2], match[1]]);
    expect(choices).toEqual([["Once a day", "false"], ["Three times a day", "true"]]);
    expect(html).toContain('class="lockprev art"');
    expect(html).not.toMatch(/earlier from Alfred|lp-slab|Every 15/);
  });
});
