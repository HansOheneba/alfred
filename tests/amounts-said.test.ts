import { describe, expect, it } from "vitest";

import { amountsSaid } from "@/lib/conversation/amounts-said";

describe("amounts said in a message", () => {
  it("reads plain, comma and shorthand amounts", () => {
    expect([...amountsSaid("lunch 25, rent GH₵1,500 and 1.2k for the trip, 2m car? 🍔 30")]).toEqual(["25.00", "1500.00", "1200.00", "2000000.00", "30.00"]);
  });
});
