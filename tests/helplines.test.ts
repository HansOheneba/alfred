import { describe, expect, it } from "vitest";

import { buildSystemPromptParts, type SystemPromptInput } from "@/lib/ai/prompts";

function parts(timezone: string, currency = "GHS") {
  return buildSystemPromptParts({
    today: "2026-12-03", timezone, currency, recent: [], context: null, preferredName: "Ama", channel: "web",
  } as SystemPromptInput);
}

describe("helplines in Alfred's caring replies", () => {
  it("gives someone in Ghana the Ghana line, never RAINN or another country's number", () => {
    const prompt = parts("Africa/Accra").join("\n");
    expect(prompt).toMatch(/0800 678 678/);
    expect(prompt).not.toMatch(/RAINN|656[-.\s]?4673|\b988\b|116 123/);
    expect(prompt).toMatch(/never give a helpline or number from memory/i);
  });

  it("gives no number at all when the time zone doesn't say where they are", () => {
    const prompt = parts("Asia/Ulaanbaatar", "MNT").join("\n");
    expect(prompt).not.toMatch(/\b\d{3}\b[ -]?\d{3}/);
    expect(prompt).toMatch(/local emergency services or someone they trust/);
  });

  it("puts the matched line only in the per-message part, so the cached part is the same everywhere", () => {
    const [accra, accraMessage] = parts("Africa/Accra");
    const [london, londonMessage] = parts("Europe/London");
    // The time zone line was already in the cached part; everything else must match byte for byte.
    expect(accra.replaceAll("Africa/Accra", "Europe/London")).toBe(london);
    expect(accra).not.toMatch(/0800 678 678|116 123/);
    expect(accraMessage).toMatch(/0800 678 678/);
    expect(londonMessage).toMatch(/116 123/);
  });
});
