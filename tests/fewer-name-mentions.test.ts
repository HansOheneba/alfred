import { describe, expect, it } from "vitest";

import { withoutName } from "@/lib/ai/voice";

describe("calling them by name", () => {
  it("drops their name from replies", () => {
    expect(withoutName("Got it, Mitch. That's GH₵7.00 on Transport.", "Mitch")).toBe("Got it. That's GH₵7.00 on Transport.");
    expect(withoutName("Mitch, you've spent GH₵40.00 today.", "Mitch")).toBe("You've spent GH₵40.00 today.");
    expect(withoutName("Nice work, Mitch! You're under budget.", "Mitch")).toBe("Nice work! You're under budget.");
    expect(withoutName("Sure, Mitch, here it is.", "Mitch")).toBe("Sure, here it is.");
    expect(withoutName("Hi Mitch! What did you spend today?", "Mitch")).toBe("Hi! What did you spend today?");
    expect(withoutName("Anytime, mitch", "Mitch")).toBe("Anytime");
  });

  it("leaves other words and other people alone", () => {
    expect(withoutName("You paid Mitchell GH₵50.00.", "Mitch")).toBe("You paid Mitchell GH₵50.00.");
    expect(withoutName("Got it, Kofi owes you GH₵20.00.", "Mitch")).toBe("Got it, Kofi owes you GH₵20.00.");
    expect(withoutName("Got it.", "")).toBe("Got it.");
  });

  it("keeps it when they ask about their name", () => {
    expect(withoutName("Your name is Mitch.", "Mitch", "what's my name?")).toBe("Your name is Mitch.");
    expect(withoutName("I'll call you Mitch from now on.", "Mitch", "call me Mitch")).toBe("I'll call you Mitch from now on.");
  });
});
