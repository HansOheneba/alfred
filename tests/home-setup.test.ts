import { describe, expect, it } from "vitest";

import { markFor, money, signed } from "@/app/components/money-format";
import { setupDone, setupExamples, setupGreeting, setupRows, setupSteps } from "@/lib/web/home-setup";

describe("Home setup checklist", () => {
  it("starts with nothing ticked", () => {
    const steps = setupSteps({ rows: [], budgetCount: 0 });
    expect(steps.map((step) => [step.label, step.done])).toEqual([
      ["Record money you received", false],
      ["Log your first spend", false],
      ["Set a budget", false],
    ]);
    expect(setupDone(steps)).toBe(false);
  });

  it("ticks each step from what's saved", () => {
    expect(setupSteps({ rows: [{ type: "income" }], budgetCount: 0 }).map((step) => step.done)).toEqual([true, false, false]);
    expect(setupSteps({ rows: [{ type: "expense" }], budgetCount: 0 }).map((step) => step.done)).toEqual([false, true, false]);
    expect(setupSteps({ rows: [], budgetCount: 2 }).map((step) => step.done)).toEqual([false, false, true]);
  });

  it("ticks from Home's monthly totals and latest payments, since Home gets no full list", () => {
    expect(setupRows([{ income: 0, spent: 0 }, { income: 200000, spent: 0 }], [])).toEqual([{ type: "income" }]);
    expect(setupRows([{ income: 0, spent: 0 }], [{ type: "expense" }])).toEqual([{ type: "expense" }]);
    expect(setupRows([{ income: 0, spent: 5000 }], [{ type: "income" }]).map((row) => row.type).sort()).toEqual(["expense", "income"]);
    expect(setupRows([{ income: 0, spent: 0 }], [])).toEqual([]);
  });

  it("is done only when all three are", () => {
    expect(setupDone(setupSteps({ rows: [{ type: "income" }, { type: "expense" }], budgetCount: 0 }))).toBe(false);
    expect(setupDone(setupSteps({ rows: [{ type: "expense" }, { type: "income" }], budgetCount: 1 }))).toBe(true);
  });

  it("opens Tell Alfred with words typed in for every step, a budget too", () => {
    const [earn, spend, budget] = setupSteps({ rows: [], budgetCount: 0 });
    expect(decodeURIComponent(earn.href)).toBe("/chat?question=I received ");
    expect(decodeURIComponent(spend.href)).toBe("/chat?question=Spent ");
    expect(decodeURIComponent(budget.href)).toBe("/chat?question=I want to set a budget ");
  });

  it("greets by first name, or without one", () => {
    expect(setupGreeting("Ama Mensah")).toBe("Hi Ama, let's set up your month");
    expect(setupGreeting("  ")).toBe("Let's set up your month");
  });

  it("sizes the examples for the currency", () => {
    expect(setupExamples("PLN")).toEqual(["Spent 40 on lunch", "Got paid 4,000", "Netflix 45"]);
    expect(setupExamples("usd")).toEqual(["Spent 12 on lunch", "Got paid 3,000", "Netflix 15"]);
    expect(setupExamples("NGN")[1]).toBe("Got paid 400,000");
  });
});

describe("zero never has a minus", () => {
  it("money leaves the sign off zero", () => {
    expect(money(0, "PLN")).toBe("PLN 0.00");
    expect(money(-0, "PLN")).toBe("PLN 0.00");
    expect(money(-150, "PLN")).toBe("−PLN 1.50");
  });

  it("signed and markFor drop the sign when the amount shows as zero", () => {
    expect(signed("−", money(0, "PLN"))).toBe("PLN 0.00");
    expect(signed("+", "GHS 0")).toBe("GHS 0");
    expect(signed("−", "GHS 12.00")).toBe("−GHS 12.00");
    expect(signed("+", "0.0%")).toBe("0.0%");
    expect(markFor("−", 0)).toBe("");
    expect(markFor("−", 0.4)).toBe("");
    expect(markFor("+", 2500)).toBe("+");
  });
});

describe("the Record money you received prompt", () => {
  it("finishes into a line Alfred reads as money in with no model call", async () => {
    const { simpleIncome } = await import("@/lib/finance/simple-log");
    expect(simpleIncome("I received 500", "GHS")).toMatchObject({ amount: expect.anything() });
  });
});
