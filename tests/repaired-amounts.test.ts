import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { repairedAmounts } from "@/lib/finance/repaired-amounts";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// "spent 1o on lunch" was saved as 10.00 without a word: a guessed amount must be shown before it's saved.
const NOW = new Date("2026-12-02T14:00:00.000Z");

async function say(text: string) {
  const store = new MemoryFinanceStore();
  const owner = profile(42);
  // The model isn't needed for a plain spend; when it is reached here, it can't read the message.
  const interpret = vi.fn(async () => { throw new AiError("invalid", "unreadable"); });
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning: new MemoryLearningLog(), interpret, now: () => NOW,
    createId: () => "7a1b2c3d-9999-4999-8999-000000000078", createActionId: () => "repaired-amount-action",
  };
  const result = await handleProfileTurn(owner, { text, clientId: "6f0a3c2e-7777-4777-8777-000000000002" }, deps);
  const saved = (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active");
  const pending = (await store.listPendingActions(owner.profileId)).filter((row) => row.status === "pending");
  return { result, saved, pending };
}

describe("amounts Alfred had to repair", () => {
  it.each([
    ["spent 1o on lunch", "10.00"],
    ["spent 1O on lunch", "10.00"],
    ["spent l0 on lunch", "10.00"],
    ["spent 2oo on transport", "200.00"],
    ["spent 1,5oo on rent", "1500.00"],
    ["paid 4o for airtime", "40.00"],
  ])("%s shows the card with %s instead of saving", async (text, amount) => {
    const { saved, pending, result } = await say(text);
    expect(saved).toEqual([]);
    expect(result.text).toMatch(/^Save this\?/);
    expect(result.text).toContain(`GH₵${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    expect(pending).toHaveLength(1);
  });

  it.each([
    ["spent 10 on lunch", "10.00"],
    ["spent 200 on transport", "200.00"],
    ["paid 40 for airtime", "40.00"],
  ])("a clean amount still saves straight away: %s", async (text, amount) => {
    const { saved, pending } = await say(text);
    expect(saved.map((row) => row.amount)).toEqual([amount]);
    expect(pending).toEqual([]);
  });

  it.each([
    "spent 10 on Galaxy S10 case",
    "spent 10 on lunch at 1pm",
    "lol",
    "Io",
    "bought 2 bottles of 1l water for 10",
  ])("leaves anything that isn't a repaired amount alone: %s", (text) => {
    expect(repairedAmounts(text)).toEqual({ text, repaired: false });
  });
});
