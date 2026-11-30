import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: () => null }));

import { budgetsToMake } from "@/app/onboarding/onboarding-flow";

describe("the budgets onboarding says it will make", () => {
  it("shows one Food budget, with its amount, when Groceries and Eating out are both picked", () => {
    const made = budgetsToMake({ income: { bracket: "5k_10k", amount: null, label: "GHS 5k – 10k" }, budgets: ["groceries", "eating"] });
    expect(made).toEqual([{ category: "Food", amount: "1350.00", pick: "groceries" }]);
  });

  it("uses a typed income and keeps separate categories apart", () => {
    const made = budgetsToMake({ income: { bracket: "2k_5k", amount: "4000.00", label: "GHS 4,000.00" }, budgets: ["transport", "rent"] });
    expect(made.map(({ category, amount }) => [category, amount])).toEqual([["Transport", "400.00"], ["Rent & home", "1000.00"]]);
  });
});
