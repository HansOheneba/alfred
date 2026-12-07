import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CORE_INTENTS, FEATURES, historyBody } from "@/lib/ai/features";
import { buildSystemPromptParts } from "@/lib/ai/prompts";

const prompt = () => buildSystemPromptParts({
  today: "2026-12-05", timezone: "Africa/Accra", currency: "GHS", recent: [], context: null, preferredName: "Ama", channel: "web",
} as unknown as Parameters<typeof buildSystemPromptParts>[0]);

describe("Alfred knows the app's features", () => {
  it("has every feature in the cached part of its instructions", () => {
    const [cached, perMessage] = prompt();
    for (const feature of FEATURES) expect(cached).toContain(`${feature.name}: ${feature.text}`);
    expect(perMessage).not.toContain("Milestones:");
    expect(cached).toMatch(/weekly goal is 3 days between Monday and Sunday/);
  });

  it("gives every intent the server writes a feature, so a new one can't ship unexplained", () => {
    const files = execFileSync("git", ["ls-files", "lib", "app"], { encoding: "utf8" }).split("\n").filter((file) => /\.tsx?$/.test(file));
    const actions = new Set([...readFileSync("lib/finance/schemas.ts", "utf8").matchAll(/z\.literal\("([a-z_]+)"\)/g)].map((match) => match[1]));
    const known = new Set([...CORE_INTENTS, ...FEATURES.flatMap((feature) => feature.intents)]);
    const written = new Set(files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/intent: [`"]([a-z_-]+)/g)].map((match) => match[1])));
    expect(written.has("milestone")).toBe(true);
    expect([...written].filter((intent) => !known.has(intent) && !actions.has(intent))).toEqual([]);
  });
});

describe("what the model reads for a Chat message with a card", () => {
  it("names the Milestones card, so \"What's this?\" has something to answer", () => {
    expect(historyBody({ body: "1 of 7 days this week. Two more to reach your weekly goal.", milestone: { kind: "week", done: ["2026-12-05"], title: "1 of 7 days this week", sub: "Two more to reach your weekly goal.", chip: null } }))
      .toBe("[Milestones card] 1 of 7 days this week. Two more to reach your weekly goal.");
  });

  it("adds what a card showed after the words", () => {
    expect(historyBody({ body: "Recorded: GH₵5.00 — Gift Income · Today", receipts: [{ transactionId: "t1", item: "Gift", amount: "5.00", currency: "GHS", category: "Gift", date: "2026-12-05" }] }))
      .toBe("Recorded: GH₵5.00 — Gift Income · Today [Saved card: Gift, GHS 5.00, Gift]");
    expect(historyBody({ body: "You've spent a lot on food.", budgetOffer: { category: "Food", minor: 350_000, currency: "GHS" } }))
      .toBe("You've spent a lot on food. [Budget suggestion card: a monthly Food budget of GHS 3500.00, with Set it and Change]");
  });

  it("leaves a plain message as it is", () => {
    expect(historyBody({ body: "Logged." })).toBe("Logged.");
  });
});
