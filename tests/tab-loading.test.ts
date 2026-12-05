import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "@/app/components/app-shell";
import { AddPayment } from "@/app/components/add-payment";

/** Next's Link, where the link to `tapped` is still loading its page, as useLinkStatus reports it. */
const nav = vi.hoisted(() => ({ tapped: null as string | null }));
vi.mock("next/link", async () => {
  const { createContext, createElement: element, useContext } = await import("react");
  const Pending = createContext(false);
  return {
    default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => element(Pending.Provider, { value: href === nav.tapped }, element("a", { href, ...rest }, children)),
    useLinkStatus: () => ({ pending: useContext(Pending) }),
  };
});

afterEach(() => { nav.tapped = null; });

const shell = () => renderToStaticMarkup(createElement(AppShell, { current: "dashboard", name: "Sample", children: "Sample overview" } as Parameters<typeof AppShell>[0]));
/** Each tab, by where it goes, in the top bar and in the phone tab bar. */
function tabs(markup: string) {
  const bars = [/<nav class="alfred-ui-topNav"[\s\S]*?<\/nav>/, /<nav class="alfred-ui-dock"[\s\S]*?<\/nav>/].map((bar) => markup.match(bar)![0]);
  return bars.map((bar) => Object.fromEntries([...bar.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, inner]) => [href, inner])));
}
const spinning = (tab: string) => tab.includes("alfred-spin");
/** The tab's own icon, filled when it's the open tab and outlined otherwise. */
const icon = (tab: string) => /<svg[^>]*class="alfred-navIcon/.test(tab) && !spinning(tab);

describe("main tabs show they are loading", () => {
  it("swaps the tapped tab's icon for a spinner while its page loads, in both bars", () => {
    nav.tapped = "/budgets";
    for (const bar of tabs(shell())) {
      expect(spinning(bar["/budgets"])).toBe(true);
      expect(icon(bar["/budgets"])).toBe(false);
      expect(bar["/budgets"]).toContain("Budgets");
      for (const other of ["/chat", "/dashboard", "/activity", "/settings"]) {
        expect(spinning(bar[other])).toBe(false);
        expect(icon(bar[other])).toBe(true);
      }
    }
  });

  it("shows every tab's own icon when nothing is loading", () => {
    for (const bar of tabs(shell())) {
      expect(Object.keys(bar)).toEqual(["/chat", "/dashboard", "/activity", "/budgets", "/settings"]);
      for (const tab of Object.values(bar)) {
        expect(spinning(tab)).toBe(false);
        expect(icon(tab)).toBe(true);
      }
    }
  });

  it("gives Tell Alfred the same spinner while the chat opens", () => {
    expect(renderToStaticMarkup(createElement(AddPayment))).not.toContain("alfred-spin");
    nav.tapped = "/chat";
    const markup = renderToStaticMarkup(createElement(AddPayment, { href: "/chat" }));
    expect(markup).toContain("alfred-spin");
    expect(markup).toContain("Tell Alfred");
  });
});
