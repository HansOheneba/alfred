import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountingRowAction } from "@/app/dashboard/accounting-row-action";
import { BillsCard } from "@/app/dashboard/bills-card";
import { DashboardClient } from "@/app/dashboard/dashboard-client";
import { NeedsLabel } from "@/app/components/needs-label";
import { StatsPanel } from "@/app/chat/stats-panel";
import { reviewRow } from "@/lib/bank/notify";
import { buildAccountingView } from "@/lib/finance/accounting/view";
import { emptyAccountingState } from "@/lib/finance/accounting/types";
import { accountsAreaOn } from "@/lib/web/accounts-area";
import { buildChatContext } from "@/lib/web/chat-context";
import { hiddenAccountsRedirect } from "@/lib/web/hidden-accounts";
import type { Ledger, LedgerBankItem } from "@/lib/web/ledger";

vi.mock("next/navigation", async (original) => ({ ...await original<typeof import("next/navigation")>(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const FLAG = "NEXT_PUBLIC_ALFRED_ACCOUNTS";
const PAYMENT = "0f2c6f1e-4b7a-4c1d-9e2f-3a4b5c6d7e8f";
const ACCOUNTS_LINK = /href="(?:\/ui-preview)?\/(?:accounts|review)(?:[?#"/])/;

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

function setFlag(on: boolean) { vi.stubEnv(FLAG, on ? "on" : ""); }

function waiting(count: number): LedgerBankItem[] {
  return Array.from({ length: count }, (_, index) => ({ id: `held-${index}`, direction: "out" as const, amount: "1.00", currency: "GHS", counterparty: "Sample store", occurredAt: "2026-11-05T12:00:00Z", question: `Sample waiting item ${index}` }));
}

function ledger(): Ledger {
  const state = emptyAccountingState("synthetic-flag-reviewer");
  state.accounts.push({ id: "synthetic-cash", label: "Fictional cash", provider: "Cash", currency: "GHS", includeInCash: true, createdAt: "2026-11-02T10:00:00Z" });
  state.snapshots.push({ id: "synthetic-balance", accountId: "synthetic-cash", balanceMinor: 12345, occurredAt: "2026-11-02T10:00:00Z", sourceId: "synthetic-opening-balance", sourceMovementId: null });
  const view = buildAccountingView(state, "GHS");
  return {
    today: "2026-11-02", currency: "GHS", rows: [], budgets: [], goals: [], insights: [], owed: [], owe: [], bills: [], upcomingBills: [], renewalSuggestions: [],
    bank: { connected: true, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: waiting(5), balances: [] },
    accounting: { availability: "ready", revision: 0, balances: view.balances, loans: [], issues: [] },
  };
}

/** Every component in the app that used to link into Accounts, rendered once. */
function linkSurfaces(): Record<string, string> {
  const withRows = ledger();
  const empty = ledger(); empty.accounting!.balances = buildAccountingView(emptyAccountingState("synthetic-flag-reviewer"), "GHS").balances; empty.bank.needsLabel = [];
  const setupContext = buildChatContext(empty);
  return {
    "getting started": renderToStaticMarkup(createElement(DashboardClient, { ledger: withRows, name: "Reviewer", timeZone: "Africa/Accra", setup: { showBlockedSetup: false, hasAccount: true, hasTransaction: false, hasBudget: false, completedCount: 1, isEmpty: true } } as never)),
    "bills card": renderToStaticMarkup(createElement(BillsCard, { bills: [], upcoming: [], suggestions: [], currency: "GHS", today: "2026-11-02", showCategoryLink: true })),
    "accounting row": renderToStaticMarkup(createElement(AccountingRowAction, {})),
    "needs a label": renderToStaticMarkup(createElement(NeedsLabel, { items: waiting(3), limit: 3, totalCount: 9 })),
    "chat side panel": renderToStaticMarkup(createElement(StatsPanel, { context: buildChatContext(withRows) })),
    "chat first use": renderToStaticMarkup(createElement(StatsPanel, { context: setupContext })),
  };
}

describe("Accounts area flag", () => {
  it("is off unless set to on", () => {
    expect(accountsAreaOn(undefined)).toBe(false);
    expect(accountsAreaOn("")).toBe(false);
    expect(accountsAreaOn("1")).toBe(false);
    expect(accountsAreaOn("true")).toBe(false);
    expect(accountsAreaOn("on")).toBe(true);
    expect(accountsAreaOn(" ON ")).toBe(true);
  });

  it("reads the environment each time it is asked", () => {
    setFlag(false); expect(accountsAreaOn()).toBe(false);
    setFlag(true); expect(accountsAreaOn()).toBe(true);
  });
});

describe("with the Accounts area off", () => {
  it("returns the app's 404 for /accounts and for /review instead of redirecting there", async () => {
    setFlag(false);
    const { default: AccountsPage } = await import("@/app/accounts/page");
    const { default: ReviewPage } = await import("@/app/review/page");
    for (const page of [() => AccountsPage(), () => ReviewPage()]) {
      try { page(); throw new Error("expected a 404"); }
      catch (error) { expect((error as { digest?: string }).digest).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/); }
    }
  });

  it("still sends old payment notifications on to Chat, and nothing else", () => {
    setFlag(false);
    const moved = hiddenAccountsRedirect(new NextRequest(`https://alfred.invalid/accounts?payment=${PAYMENT}&tab=needs-attention`));
    expect(moved?.status).toBe(307);
    expect(moved?.headers.get("location")).toBe(`https://alfred.invalid/chat?payment=${PAYMENT}`);
    expect(hiddenAccountsRedirect(new NextRequest("https://alfred.invalid/accounts?tab=needs-attention"))).toBeNull();
    expect(hiddenAccountsRedirect(new NextRequest("https://alfred.invalid/accounts?payment=not-a-payment"))).toBeNull();
    expect(hiddenAccountsRedirect(new NextRequest(`https://alfred.invalid/review?payment=${PAYMENT}`))).toBeNull();
  });

  it("shows no link to Accounts or /review anywhere it used to appear", () => {
    setFlag(false);
    for (const [surface, html] of Object.entries(linkSurfaces())) expect(html, surface).not.toMatch(ACCOUNTS_LINK);
    const surfaces = linkSurfaces();
    expect(surfaces["bills card"]).not.toContain("Categorise an incoming payment");
    expect(surfaces["accounting row"]).toBe("");
    expect(surfaces["needs a label"]).toContain("Sample waiting item 0");
    expect(reviewRow(5)).toEqual([]);
  });

  it("leaves Accounts out of the preview navigation", async () => {
    setFlag(false);
    const { PREVIEW_NAV } = await import("@/app/ui-preview/preview-shell");
    expect(PREVIEW_NAV.map((item) => item.section)).not.toContain("accounts");
    expect(PREVIEW_NAV.map((item) => item.href).filter((href) => /\/(accounts|review)\b/.test(href))).toEqual([]);
  });

  it("gates every link into Accounts left in the source", () => {
    // Anything that writes an /accounts or /review address must check the flag.
    const root = path.resolve(__dirname, "..");
    const allowed = new Set(["app/review/page.tsx", "app/ui-preview/preview-screen.tsx", "app/ui-preview/[section]/page.tsx", "lib/web/hidden-accounts.ts", "lib/web/activity-handoff.ts"]);
    const address = /["'`](?:\/ui-preview)?\/(?:accounts|review)(?=[?#"'`/])|\$\{DASHBOARD_URL\}\/(?:accounts|review)\b/;
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const full = path.join(dir, name); if (statSync(full).isDirectory()) walk(full); else if (/\.(tsx?|js)$/.test(name) && !/ 2\./.test(name)) files.push(path.relative(root, full)); } };
    for (const dir of ["app", "lib"]) walk(path.join(root, dir));
    const ungated = files.filter((file) => !file.startsWith("app/accounts/") && !allowed.has(file))
      .filter((file) => { const source = readFileSync(path.join(root, file), "utf8"); return address.test(source) && !source.includes("accountsAreaOn"); });
    expect(ungated).toEqual([]);
  });
});

describe("with the Accounts area on", () => {
  it("keeps /review going to Needs attention", async () => {
    setFlag(true);
    const { default: ReviewPage } = await import("@/app/review/page");
    try { ReviewPage(); throw new Error("expected a redirect"); }
    catch (error) { expect((error as { digest?: string }).digest).toContain("/accounts?tab=needs-attention"); }
  });

  it("keeps the payment redirect to the Accounts page itself", () => {
    setFlag(true);
    expect(hiddenAccountsRedirect(new NextRequest(`https://alfred.invalid/accounts?payment=${PAYMENT}`))).toBeNull();
  });

  it("keeps every link into Accounts", async () => {
    setFlag(true);
    const surfaces = linkSurfaces();
    for (const [surface, html] of Object.entries(surfaces)) expect(html, surface).toMatch(ACCOUNTS_LINK);
    expect(surfaces["bills card"]).toContain("Categorise an incoming payment");
    expect(reviewRow(5)).toEqual([[{ text: "Review all 5 on the web", url: expect.stringMatching(/\/review$/) }]]);
    const { PREVIEW_NAV } = await import("@/app/ui-preview/preview-shell");
    expect(PREVIEW_NAV.map((item) => item.section)).toContain("accounts");
  });
});
