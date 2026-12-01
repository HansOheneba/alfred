import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatSide } from "@/app/chat/chat-side";
import { welcomeFor } from "@/lib/conversation/welcome";
import { exampleAmount, exampleSpend } from "@/lib/finance/example-money";
import type { LedgerRow } from "@/lib/finance/analytics";
import { CAPABILITY_TEXT, GREETING_TEXT, helpText } from "@/lib/telegram/messages";
import { buildChatContext } from "@/lib/web/chat-context";
import type { Ledger } from "@/lib/web/ledger";
import type { UserProfile } from "@/lib/config";

const profile = (currency: string, preferredName = ""): UserProfile => ({
  profileId: "synthetic-profile",
  telegramUserId: 1,
  spreadsheetId: "synthetic-sheet",
  currency,
  timezone: "UTC",
  preferredName,
  communicationPreference: "concise",
});

const EXAMPLES = { PLN: "Spent 40 zł on lunch", USD: "Spent $12 on lunch", GHS: "Spent GH₵50 on lunch" } as const;

describe("chat examples in the person's own currency", () => {
  it.each(Object.entries(EXAMPLES))("writes the %s example the way that currency is written", (currency, example) => {
    expect(exampleSpend(currency)).toBe(example);
  });

  it("falls back to a sensible amount for a currency not in the table", () => {
    expect(exampleSpend("BOB")).toMatch(/^Spent .*20.* on lunch$/);
    expect(exampleAmount(20, "ZZZ")).toBe("ZZZ 20");
  });

  it.each(Object.entries(EXAMPLES))("welcome and help use %s", async (currency, example) => {
    const welcome = await welcomeFor(profile(currency), null);
    const help = helpText({ currency });
    expect(welcome).toContain(example);
    expect(help).toContain(example);
    for (const other of Object.values(EXAMPLES).filter((item) => item !== example)) {
      expect(welcome).not.toContain(other);
      expect(help).not.toContain(other);
    }
  });

  it("keeps the welcome free of any one country", async () => {
    const welcome = await welcomeFor(profile("PLN"), null);
    expect(welcome).not.toMatch(/MoMo|cedi|Kofi|GH₵|₵/);
  });

  it("leaves no hardcoded currency in chat copy", () => {
    const fixed = [GREETING_TEXT, CAPABILITY_TEXT];
    for (const text of fixed) expect(text).not.toMatch(/GH₵|₵|GHS|cedi|₦|€|£|zł|\$\d/);
    const files = ["lib/conversation/welcome.ts", "app/chat/chat-panel.tsx", "app/chat/chat-side.tsx"];
    for (const file of files) expect(readFileSync(file, "utf8")).not.toMatch(/GH₵|₵|GHS|cedi|₦|€|£|zł|\$\d/);
  });
});

describe('"What can you do?"', () => {
  it("answers in at most two short sentences, with no hello", () => {
    for (const currency of Object.keys(EXAMPLES)) {
      const help = helpText({ currency });
      expect(help.split(/(?<=[.!?]['"]?)\s+/).filter(Boolean).length).toBeLessThanOrEqual(2);
      expect(help.length).toBeLessThan(170);
      expect(help).not.toMatch(/good to meet you/i);
    }
  });

  it("says good to meet you only in the first welcome, with the first name when there is one", async () => {
    expect(await welcomeFor(profile("USD", "Mitch Ivan"), null)).toMatch(/^Hi Mitch, good to meet you\./);
    expect(await welcomeFor(profile("USD"), null)).toMatch(/^Good to meet you\./);
  });
});

describe("This month so far", () => {
  const ledger = (rows: LedgerRow[]) => ({ today: "2026-11-05", currency: "PLN", rows, budgets: [], goals: [], insights: [], owed: [], owe: [], bank: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: [], balances: [] } }) as unknown as Ledger;
  const row: LedgerRow = { id: "r1", date: "2026-11-03", type: "expense", minor: 4000, amount: "40.00", currency: "PLN", category: "Food", description: "Lunch", paymentMethod: "Card" };
  const render = (rows: LedgerRow[]) => renderToStaticMarkup(createElement(ChatSide, { context: buildChatContext(ledger(rows)) }));

  it("shows one calm line when nothing is logged this month", () => {
    const html = render([]);
    expect(html).toContain("Nothing logged yet this month.");
    expect(html).not.toContain("Money in");
  });

  it("shows Money in, Spent and Left after the first payment", () => {
    const html = render([row]);
    expect(html).not.toContain("Nothing logged yet this month.");
    expect(html).toContain("Money in");
    expect(html).toContain("Spent");
    expect(html).toContain("Left");
  });

  it("counts only this month's payments", () => {
    expect(render([{ ...row, date: "2026-10-28" }])).toContain("Nothing logged yet this month.");
  });
});
