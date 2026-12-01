import { describe, expect, it } from "vitest";

import { dropRepeatedName } from "@/lib/conversation/name-once";

describe("the person's name in a reply", () => {
  const earlier = ["Got it, Ama. Logged GHS 5.00 for Kenkey."];
  it("comes out when a recent reply already used it", () => {
    expect(dropRepeatedName("Got it, Ama. Logged GHS 7.00 for Okada.", "Ama", earlier)).toBe("Got it. Logged GHS 7.00 for Okada.");
    expect(dropRepeatedName("Ama, that's saved.", "Ama", earlier)).toBe("That's saved.");
    expect(dropRepeatedName("Nice one, Ama!", "Ama", earlier)).toBe("Nice one!");
    expect(dropRepeatedName("Got it, Test Bot.", "Test Bot", ["Thanks, Test Bot."])).toBe("Got it.");
  });
  it("stays when it hasn't been used lately, or isn't there", () => {
    expect(dropRepeatedName("Got it, Ama.", "Ama", ["Logged GHS 5.00."])).toBe("Got it, Ama.");
    expect(dropRepeatedName("Got it.", "Ama", earlier)).toBe("Got it.");
    expect(dropRepeatedName("Got it, Ama.", null, earlier)).toBe("Got it, Ama.");
  });
});

describe("stock openers", () => {
  it("drops \"Got it\" before the real reply, and keeps a reply that is only that", async () => {
    const { dropStockOpener } = await import("@/lib/conversation/name-once");
    expect(dropStockOpener("Got it, GH₵50.00 for QA Bolt is recorded under Transport today.")).toBe("GH₵50.00 for QA Bolt is recorded under Transport today.");
    expect(dropStockOpener("Got it — lunch is saved.")).toBe("Lunch is saved.");
    expect(dropStockOpener("Okay. Your food budget is set.")).toBe("Your food budget is set.");
    expect(dropStockOpener("Got it.")).toBe("Got it.");
    expect(dropStockOpener("Gotten a raise? Nice.")).toBe("Gotten a raise? Nice.");
  });
});

describe("a word that only looks like an opener", () => {
  it("stays when it's part of the sentence", async () => {
    const { dropStockOpener } = await import("@/lib/conversation/name-once");
    expect(dropStockOpener("Noted in your notebook: “I'm paid on the 25th”.")).toBe("Noted in your notebook: “I'm paid on the 25th”.");
  });
});
