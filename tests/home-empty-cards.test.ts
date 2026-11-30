import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/components/add-payment", () => ({ AddPayment: () => null, PaymentForm: () => null }));
vi.mock("@/app/components/category-catalog", () => ({ useCategoryLook: () => () => ({ tone: "other", icon: "tag" }) }));

import { HomeScreen } from "@/app/dashboard/home";

const home = (monthly: { month: string; income: number; spent: number }[], monthCategories: Record<string, { category: string; minor: number }[]>) => renderToStaticMarkup(
  createElement(HomeScreen, { name: "Sample", currency: "USD", today: "2026-11-20", monthly, monthCategories: monthCategories as never, budgets: [], recent: [], hasPayments: true }),
);

describe("Home's comparison cards with too little history", () => {
  it("say what each card will show instead of drawing empty charts", () => {
    const html = home([{ month: "2026-11", income: 500, spent: 120 }], { "2026-11": [{ category: "Groceries", minor: 12000 }] });
    expect(html).toContain("Nothing to compare yet");
    expect(html).toContain("Your months will line up here");
    expect(html).not.toContain("Average kept each month");
  });

  it("draw the charts once there is a month before this one", () => {
    const html = home(
      [{ month: "2026-10", income: 400, spent: 90 }, { month: "2026-11", income: 500, spent: 120 }],
      { "2026-10": [{ category: "Groceries", minor: 9000 }], "2026-11": [{ category: "Groceries", minor: 12000 }] },
    );
    expect(html).not.toContain("Nothing to compare yet");
    expect(html).not.toContain("Your months will line up here");
    expect(html).toContain("Average kept each month");
  });
});
