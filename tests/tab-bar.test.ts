import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppShell, type Section } from "@/app/components/app-shell";

/** The phone tab bar as someone sees it: each tab's name, whether it is the open page, and which icon it shows. */
function phoneTabs(current: Section) {
  const markup = renderToStaticMarkup(createElement(AppShell, { current, name: "Sample", children: "Sample content" }));
  const nav = markup.match(/<nav[^>]*aria-label="Main \(mobile\)"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  if (!nav) throw new Error("No phone tab bar");
  return [...nav.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attributes, inner]) => ({
    name: inner.match(/<span>([^<]+)<\/span>$/)?.[1],
    href: attributes.match(/href="([^"]+)"/)?.[1],
    open: attributes.includes('aria-current="page"'),
    icon: inner.match(/data-icon="(\w+)"/)?.[1],
  }));
}

describe("phone tab bar", () => {
  it("shows five named tabs in order", () => {
    expect(phoneTabs("dashboard").map(({ name, href }) => [name, href])).toEqual([
      ["Alfred", "/chat"],
      ["Dashboard", "/dashboard"],
      ["Activity", "/activity"],
      ["Budgets", "/budgets"],
      ["Settings", "/settings"],
    ]);
  });

  it.each([
    ["chat", "Alfred"],
    ["dashboard", "Dashboard"],
    ["activity", "Activity"],
    ["budgets", "Budgets"],
    ["settings", "Settings"],
  ] as const)("on %s, marks %s as the open page with the filled icon and the rest with outlines", (current, openName) => {
    const tabs = phoneTabs(current);
    expect(tabs.filter((tab) => tab.open).map((tab) => tab.name)).toEqual([openName]);
    for (const tab of tabs) expect(tab.icon).toBe(tab.name === openName ? "filled" : "outline");
  });

  it("shows only outlines on a page that is not one of the tabs", () => {
    const tabs = phoneTabs("accounts");
    expect(tabs.some((tab) => tab.open)).toBe(false);
    expect(tabs.every((tab) => tab.icon === "outline")).toBe(true);
  });

  it("keeps filled icons in the wider-screen top bar", () => {
    const markup = renderToStaticMarkup(createElement(AppShell, { current: "activity", name: "Sample", children: "Sample content" }));
    const top = markup.match(/<nav[^>]*aria-label="Main"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect(top.match(/data-icon="(\w+)"/g)).toEqual(Array(5).fill('data-icon="filled"'));
  });
});
