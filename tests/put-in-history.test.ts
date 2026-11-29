import { describe, expect, it } from "vitest";

import { putInHistory } from "@/lib/investments/put-in-history";
import type { Contribution } from "@/lib/investments/store";

const put = (occurredOn: string, amount: string, currency = "GHS"): Contribution => ({ id: occurredOn + amount, investmentId: "fund", amount, currency, occurredOn, bankMessageId: null, note: "" });

describe("putInHistory", () => {
  it("adds up what was put in by the end of each month, ending at the total", () => {
    const result = putInHistory([put("2026-07-03", "1000.00"), put("2026-09-10", "500.00"), put("2026-11-02", "1000.00"), put("2026-11-20", "-200.00")], { today: "2026-11-29", investedGhs: 4300, usdGhs: null });
    expect(result.months.map((item) => item.month)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(result.months.map((item) => item.putInGhs)).toEqual([2000, 3000, 3000, 3500, 3500, 4300]);
    expect(result.thisMonthGhs).toBe(800);
  });

  it("converts dollars when the rate is known and skips other currencies", () => {
    const result = putInHistory([put("2026-11-01", "10.00", "USD"), put("2026-11-02", "5.00", "EUR")], { today: "2026-11-29", investedGhs: null, usdGhs: 15, months: 2 });
    expect(result.months).toEqual([{ month: "2026-10", putInGhs: 0 }, { month: "2026-11", putInGhs: 150 }]);
    expect(result.thisMonthGhs).toBe(150);
  });

  it("ignores future-dated contributions", () => {
    const result = putInHistory([put("2026-12-05", "100.00")], { today: "2026-11-29", investedGhs: 0, usdGhs: null, months: 1 });
    expect(result).toEqual({ months: [{ month: "2026-11", putInGhs: 0 }], thisMonthGhs: 0 });
  });
});
