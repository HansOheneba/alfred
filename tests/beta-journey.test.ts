import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { removeCategoryFor } from "@/lib/finance/category-remove";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { onboardingAnswersSchema } from "@/lib/onboarding/answers";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { setupExamples, setupRows, setupSteps } from "@/lib/web/home-setup";
import { profile } from "./helpers";

/**
 * The brief's last check, as far as it can run without a real sign-in: someone new, in a currency
 * that isn't cedis, finishes onboarding's five screens, logs a first spend, confirms one, undoes
 * one, sets a budget and removes a category, with no errors on the way.
 */
describe("a new person's first day, in zloty", () => {
  it("onboards, logs, confirms, undoes, budgets and removes a category without an error", async () => {
    const owner = profile(42, { currency: "PLN" });
    const store = new MemoryFinanceStore();
    const messages = new MemoryMessageLog();
    const NOW = new Date("2026-12-02T10:00:00.000Z");
    let id = 0, cards = 0, turn = 0;
    // The model is only needed for the two messages rules can't read; anything else reaching it is a failure.
    const interpret = vi.fn(async (request: { text: string }): Promise<InterpretedAction> => {
      if (/taxi/i.test(request.text)) return { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "25.00", currency: "PLN", category: "Transport", description: "Taxi", date: "2026-12-01", payment_method: null, notes: null }] } as InterpretedAction;
      if (/QA stuff/i.test(request.text)) return { type: "set_budget", category: "QA stuff", amount: "200.00", currency: null, period: null } as InterpretedAction;
      throw new Error(`The model was asked about "${request.text}"`);
    });
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Europe/Warsaw", currency: "PLN", confirmTransactions: "auto" },
      store, messages, now: () => new Date(NOW.getTime() + turn * 60_000), interpret: interpret as StudioDeps["interpret"],
      createId: () => `7a1b2c3d-4242-4242-8242-${String(++id).padStart(12, "0")}`,
      createActionId: () => `journey-card-${++cards}`,
    };
    const say = (text: string) => handleProfileTurn(owner, { text, clientId: `6f0a3c2e-4242-4242-8242-${String(++turn).padStart(12, "0")}` }, deps);
    const active = async () => (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active");
    const replies: string[] = [];
    const heard = <T extends { text: string }>(reply: T): T => { replies.push(reply.text); return reply; };

    // 1. The five screens send a name, a currency, check-in times and reminder strength: that is a complete finish.
    expect(onboardingAnswersSchema.safeParse({
      preferredName: "Kasia", currency: "PLN",
      checkIns: { morning: { enabled: true, time: "08:00" }, afternoon: { enabled: false, time: "13:00" }, evening: { enabled: true, time: "19:30" } },
      reminderStrength: "persistent",
    }).success).toBe(true);

    // 2. The one-tap first spend, sized for zloty.
    const first = heard(await say(setupExamples("PLN")[0]));
    expect(first.messages?.at(-1)?.receipts).toMatchObject([{ item: "Lunch", amount: "40.00", currency: "PLN", category: "Food" }]);
    expect(setupSteps({ rows: setupRows([], await active()), budgetCount: 0 }).find((step) => step.key === "spent")?.done).toBe(true);

    // 3. A payment for another day asks first; a typed yes saves it.
    const asked = heard(await say("taxi 25 yesterday"));
    expect(asked.actionId).toBeTruthy();
    expect(asked.text).toContain("Spent: ");
    expect(await active()).toHaveLength(1);
    const confirmed = heard(await say("yes"));
    expect(confirmed.settledActionId).toBe(asked.actionId);
    expect((await active()).map((row) => [row.description, row.amount, row.currency])).toEqual([["Lunch", "40.00", "PLN"], ["Taxi", "25.00", "PLN"]]);

    // 4. Undo takes back the one added last, after a yes.
    const undo = heard(await say("undo"));
    expect(undo.actionId).toBeTruthy();
    expect(undo.text).toMatch(/^Remove Taxi/);
    heard(await say("yes"));
    expect((await active()).map((row) => row.description)).toEqual(["Lunch"]);

    // 5. A budget, set in chat in their own currency.
    const budget = heard(await say("Budget 300 for food this month"));
    expect(budget.text).toBe("Food budget set to 300 zł for December.");
    expect(await store.listBudgets(owner.profileId)).toMatchObject([{ category: "Food", amount: "300.00", currency: "PLN", period: "2026-12" }]);

    // 6. A budget for a category they don't have makes it; then they remove that category.
    heard(await say("set a 200 budget for QA stuff"));
    const [made] = await store.listCategories(owner.profileId);
    expect(made).toMatchObject({ name: "QA stuff", type: "expense" });
    expect(await removeCategoryFor(store, owner, { categoryId: made.categoryId }, NOW)).toEqual({ ok: true, name: "QA stuff", movedTo: "Misc", moved: 0 });
    expect(await store.listCategories(owner.profileId)).toEqual([]);

    // Nothing along the way was an apology, a dead end or the wrong currency.
    for (const text of replies) {
      expect(text, text).not.toMatch(/couldn't|could not|nothing waiting|nothing was saved|try again|GH₵|GHS/i);
    }
    expect(interpret).toHaveBeenCalledTimes(2);
  });
});
