import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: () => null }));

import { budgetsToMake } from "@/app/onboarding/onboarding-flow";

describe("what onboarding says it will keep track of", () => {
  it("shows one Food category, with no amount, when Groceries and Eating out are both picked", () => {
    expect(budgetsToMake({ budgets: ["groceries", "eating"] })).toEqual([{ category: "Food", pick: "groceries" }]);
  });

  it("keeps separate categories apart, never with an amount", () => {
    const made = budgetsToMake({ budgets: ["transport", "rent"] });
    expect(made).toEqual([{ category: "Transport", pick: "transport" }, { category: "Rent & home", pick: "rent" }]);
    expect(made.some((item) => "amount" in item)).toBe(false);
  });
});
