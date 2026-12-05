// One command: npx vitest run --config verification/same-as-race/vitest.config.mts --silent=false
import { describe, expect, it } from "vitest";

import { describeScenario, explore, PROPERTIES, type Counterexample, type Mutation, type Property, type Scenario } from "./harness";
import { SCENARIOS } from "./scenarios";

/**
 * Properties the current code breaks, by scenario. These are findings, not
 * tolerances: each was reported with its counterexample. When a fix lands, the
 * test fails until the entry is removed.
 */
const FINDINGS: Record<string, Property[]> = {
  // A tap that dies between its two writes leaves L pointing at a deleted entry (lookalikes.ts:118-119, 123-124).
  "same-direction: Same one (may crash)": ["consistency"],
  "same-direction: Same one (may crash) + N arrives": ["consistency"],
  "opposite-direction: Same one (may crash)": ["consistency"],
  "opposite-direction: Same one (may crash) + N arrives": ["consistency", "one-other-side"],
  // After Same one joins L and E, a new text N can still claim L (automation-transfers.ts:26-27 treats every transfer_own/transfer text as open).
  "opposite-direction: Same one + Same one + N arrives": ["one-other-side"],
  "opposite-direction: Same one + Separate payment + N arrives": ["one-other-side"],
};

const show = (property: Property, example: Counterexample) =>
  `${property}: ${PROPERTIES[property]}\n  broken: ${example.detail}\n  ${example.steps.map((step, index) => `${index + 1}. ${step}`).join("\n  ")}`;

async function check(scenario: Scenario, mutation?: Mutation) {
  const started = performance.now();
  const result = await explore(scenario, mutation);
  console.log(`${mutation ? `[${mutation.name}] ` : ""}${describeScenario(scenario)}: ${result.runs} schedules in ${Math.round(performance.now() - started)} ms`);
  for (const [property, example] of result.violated) console.log(show(property, example));
  return result;
}

describe("Same one / Separate payment against new texts, double taps and crashes", () => {
  for (const scenario of SCENARIOS) {
    const name = describeScenario(scenario);
    it(name, async () => {
      const result = await check(scenario);
      expect(result.runs).toBeGreaterThan(1);
      expect([...result.violated.keys()].sort(), [...result.violated].map(([property, example]) => show(property, example)).join("\n\n")).toEqual([...(FINDINGS[name] ?? [])].sort());
    });
  }
});

/** Broken variants of the tap: each must make its property fail somewhere the real code keeps it. */
const MUTATIONS: Mutation[] = [
  {
    name: "Same one deletes the entry but never updates the message",
    breaks: "consistency",
    rewrite: ({ store, method, args }) => store === "bank" && method === "updateMessage" ? null : args,
  },
  {
    name: "Same one writes nothing but still says Got it",
    breaks: "count-once",
    rewrite: ({ method, args }) => ["updateMessage", "updateTransaction"].includes(method) ? null : args,
  },
  {
    name: "the earlier side keeps its entry when both become own money",
    breaks: "own-money",
    rewrite: ({ store, method, args }, world) => {
      const E = world.ids.E;
      if (store === "ledger" && method === "updateTransaction" && world.names.get(String(args[1])) === "E's entry") return null;
      if (store === "bank" && method === "updateMessage" && args[1] === E) {
        const patch = { ...(args[2] as Record<string, unknown>) };
        delete patch.transactionId;
        return [args[0], args[1], patch];
      }
      return args;
    },
  },
];

describe("each property can fail", () => {
  for (const mutation of MUTATIONS) {
    it(mutation.name, async () => {
      const caught: string[] = [];
      for (const scenario of SCENARIOS) {
        if ((FINDINGS[describeScenario(scenario)] ?? []).includes(mutation.breaks)) continue;
        const result = await check(scenario, mutation);
        if (result.violated.has(mutation.breaks)) {
          caught.push(describeScenario(scenario));
          break;
        }
      }
      expect(caught.length, `${mutation.breaks} never failed under "${mutation.name}"`).toBeGreaterThan(0);
    });
  }
});
