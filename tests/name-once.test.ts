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
