import { describe, expect, it } from "vitest";

import { personaLines } from "@/lib/ai/persona";
import { buildSystemPromptParts } from "@/lib/ai/prompts";

const persona = personaLines({ preferredName: "Ama", communicationPreference: "concise", toneNote: "", telegramUserId: null }, "web").join("\n");

describe("how Alfred talks in the redesign", () => {
  it("uses everyday words, no pronoun for itself, and never moves money between budgets", () => {
    expect(persona).toMatch(/everyday words/);
    expect(persona).toMatch(/never he or she/);
    expect(persona).toMatch(/Never suggest moving money from one budget to another/);
  });

  it("keeps the new rules in the cached first part of the instructions", () => {
    const [cached, perMessage] = buildSystemPromptParts({
      today: "2026-11-29", timezone: "Africa/Accra", currency: "GHS", recent: [], context: null, preferredName: "Ama", channel: "web",
    } as unknown as Parameters<typeof buildSystemPromptParts>[0]);
    expect(cached).toMatch(/give it a short new category in everyday words/);
    expect(cached).toMatch(/Never suggest moving money from one budget to another/);
    expect(perMessage).not.toMatch(/everyday words/);
  });

  it("reads shorthand amounts, asks which way a loan went, and knows currencies now convert", () => {
    const [cached, perMessage] = buildSystemPromptParts({
      today: "2026-11-30", timezone: "Africa/Accra", currency: "GHS", recent: [], context: null, preferredName: "Ama", channel: "web",
    } as unknown as Parameters<typeof buildSystemPromptParts>[0]);
    expect(cached).toMatch(/2\.5k is 2500\.00/);
    expect(cached).toMatch(/Did you lend Kofi 50, or did Kofi lend you 50\?/);
    expect(cached).toMatch(/Was that a loan or a gift\?/);
    expect(cached).toMatch(/A tip is its own payment/);
    expect(cached).toMatch(/converts everything they have saved into the new currency at today's rate/);
    expect(cached).not.toMatch(/does not convert recorded money/);
    expect(perMessage).not.toMatch(/A tip is its own payment/);
    expect(persona).toMatch(/Anytime\./);
  });
});
