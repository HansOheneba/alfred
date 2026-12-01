import { describe, expect, it } from "vitest";

import { allCurrencies, currencyName, findCurrencies, flagFor } from "@/lib/finance/currency-names";

describe("currency names", () => {
  it("gives each country's currency its flag", () => {
    expect(flagFor("USD")).toBe("🇺🇸");
    expect(flagFor("GHS")).toBe("🇬🇭");
    expect(flagFor("XOF")).toBeNull();
  });

  it("finds any currency by code or name", () => {
    const all = allCurrencies(["USD"]);
    expect(all.length).toBeGreaterThan(100);
    expect(findCurrencies(all, "yen")).toContain("JPY");
    expect(findCurrencies(all, "inr")).toContain("INR");
    expect(findCurrencies(all, "  ")).toEqual([]);
    expect(currencyName("ZAR")).toBe("South African rand");
  });
});
