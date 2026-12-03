import { describe, expect, it } from "vitest";

import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceAction } from "@/lib/finance/schemas";
import { handleStudioTurn, type StudioDeps } from "@/lib/studio/handle";
import { NOW, settings } from "./helpers";

const SAVE: FinanceAction = {
  type: "create_transaction",
  explicit: true,
  transactions: [{ transaction_type: "expense", amount: "18.00", currency: "GHS", category: "Transport", description: "QA r16 taxi", date: null }],
};

/** A studio turn on an in-memory store; the model saves the taxi first, then only offers help. */
function setup() {
  const store = new MemoryFinanceStore();
  const base = settings();
  let updates = 1_000;
  let actions = 0;
  let ids = 0;
  const said: string[] = [];
  const deps: StudioDeps = {
    settings: {
      ai: base.ai!,
      google: base.google,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "test-password" },
      authorizedUserIds: [42],
      timezone: base.timezone,
      currency: base.currency,
      confirmTransactions: base.confirmTransactions,
    },
    store,
    interpret: async (request) => {
      said.push(request.text);
      return said.length === 1 ? SAVE : { type: "chat", message: "Is there anything else I can help you with?" };
    },
    now: () => NOW,
    createId: () => `3f2a1c4e-2222-4222-8222-${String(++ids).padStart(12, "0")}`,
    createActionId: () => `actionid${String(++actions).padStart(4, "0")}`,
    nextUpdateId: () => updates++,
  };
  return { store, deps, said };
}

describe("fixing the amount of what Alfred just saved", () => {
  for (const phrase of ["make that 22", "change that to 22", "actually 22"]) {
    it(`"${phrase}" shows a card with 18 and 22, then changes the taxi to 22 and keeps its name`, async () => {
      const { store, deps, said } = setup();
      await handleStudioTurn({ userId: 42, text: "QA r16 taxi 18" }, deps);
      await handleStudioTurn({ userId: 42, text: "yes" }, deps);
      const card = await handleStudioTurn({ userId: 42, text: phrase }, deps);
      expect(card.actionId).toBeTruthy();
      expect(card.text).toBe("Change QA r16 taxi from GH₵18.00 to GH₵22.00?");
      expect((await store.listTransactions("42"))[0].amount).toBe("18.00");
      const reply = await handleStudioTurn({ userId: 42, text: "yes" }, deps);

      const active = (await store.listTransactions("42")).filter((item) => item.status === "active");
      expect(active).toHaveLength(1);
      expect(active[0].amount).toBe("22.00");
      expect(active[0].description).toMatch(/^QA r16 taxi/);
      expect(reply.text).toContain("22.00");
      expect(reply.text).not.toMatch(/anything else/i);
      // Read by rule: the model is only asked about the first message.
      expect(said).toEqual(["QA r16 taxi 18"]);
    });
  }

  it("asks first when they want every save checked", async () => {
    const { store, deps, said } = setup();
    deps.settings = { ...deps.settings, confirmTransactions: "always" };
    await handleStudioTurn({ userId: 42, text: "QA r16 taxi 18" }, deps);
    await handleStudioTurn({ userId: 42, text: "yes" }, deps);
    const card = await handleStudioTurn({ userId: 42, text: "make that 22" }, deps);
    expect(card.actionId).toBeTruthy();
    expect((await store.listTransactions("42"))[0].amount).toBe("18.00");
    await handleStudioTurn({ userId: 42, text: "yes" }, deps);
    const [taxi] = await store.listTransactions("42");
    expect(taxi).toMatchObject({ amount: "22.00", description: "QA r16 taxi" });
    expect(said).toEqual(["QA r16 taxi 18"]);
  });

  it("leaves a bare amount alone when nothing was just saved", async () => {
    const { store, deps, said } = setup();
    deps.interpret = async (request) => {
      said.push(request.text);
      return { type: "chat", message: "What was the 22 for?" };
    };
    await handleStudioTurn({ userId: 42, text: "make that 22" }, deps);
    expect(await store.listTransactions("42")).toHaveLength(0);
    expect(said).toEqual(["make that 22"]);
  });
});
