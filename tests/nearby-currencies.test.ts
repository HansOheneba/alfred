import { describe, expect, it } from "vitest";

import { DEFAULT_CURRENCIES, NEARBY_COUNTRIES, nearbyCurrencies } from "@/lib/finance/nearby-currencies";

describe("currencies offered first in onboarding", () => {
  it("puts the person's own currency first, then their neighbours'", () => {
    expect(nearbyCurrencies("GH")).toEqual(["GHS", "XOF", "NGN"]);
    expect(nearbyCurrencies("US")).toEqual(["USD", "CAD", "MXN"]);
    expect(nearbyCurrencies("ng")).toEqual(["NGN", "XOF", "GHS"]);
    expect(nearbyCurrencies("KE")[0]).toBe("KES");
    expect(nearbyCurrencies("GB")[0]).toBe("GBP");
  });

  it("falls back to the usual three when the country isn't known", () => {
    for (const country of [null, undefined, "", "XX", "T1"]) expect(nearbyCurrencies(country)).toEqual([...DEFAULT_CURRENCIES]);
  });

  it("lists three different real currencies for every country", () => {
    const real = new Set(Intl.supportedValuesOf("currency"));
    for (const country of NEARBY_COUNTRIES) {
      const codes = nearbyCurrencies(country);
      expect(codes, country).toHaveLength(3);
      expect(new Set(codes).size, country).toBe(3);
      for (const code of codes) expect(real.has(code), `${country} ${code}`).toBe(true);
    }
  });
});
