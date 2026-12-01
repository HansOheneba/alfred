import { describe, expect, it } from "vitest";

import { brief, usedShare } from "@/app/components/money-format";

describe("budget amounts that a card can hold", () => {
  it("shortens amounts from a million up and keeps the currency", () => {
    expect(brief(8_600, "GHS")).toBe("GHS 86.00");
    expect(brief(99_999_999, "GHS")).toBe("GHS 999,999.99");
    expect(brief(1_000_008_099, "GHS")).toBe("GHS 10M");
    expect(brief(123_456_789_00, "GHS")).toBe("GHS 123.5M");
    expect(brief(-250_000_000, "GHS")).toBe("−GHS 2.5M");
  });
  it("tops the share out at 999%+", () => {
    expect(usedShare(4_500, 10_000)).toBe("45%");
    expect(usedShare(1_000_008_099, 10_000)).toBe("999%+");
  });
});
