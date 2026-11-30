import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { editedRow } from "@/app/activity/activity";
import type { LedgerRow } from "@/lib/finance/analytics";

const row: LedgerRow = { id: "fictional-row", date: "2026-11-30", type: "expense", minor: 3000, amount: "30.00", currency: "GHS", category: "Food", description: "Lunch", paymentMethod: "Cash" };

describe("a saved edit in Activity", () => {
  it("shows the new amount and details straight away", () => {
    expect(editedRow(row, { amount: "1,250.5", description: "Team lunch", category: "Social" })).toEqual({ ...row, minor: 125050, amount: "1250.50", description: "Team lunch", category: "Social" });
  });

  it("keeps what wasn't changed", () => {
    expect(editedRow(row, { amount: "30.00" })).toEqual(row);
    expect(editedRow(row, { amount: "30.00", transactionType: "income", date: "2026-11-29" })).toMatchObject({ type: "income", date: "2026-11-29" });
  });
});
