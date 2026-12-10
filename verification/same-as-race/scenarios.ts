import type { FixtureName, Scenario } from "./harness";

const same = (name: string, crashable = false) => ({ name, kind: "tap" as const, sameOne: true, crashable });
const separate = (name: string) => ({ name, kind: "tap" as const, sameOne: false });
const arrives = { name: "ingest", kind: "ingest" as const };

export const SCENARIOS: Scenario[] = (["same-direction", "opposite-direction"] as FixtureName[]).flatMap((fixture): Scenario[] => [
  { fixture, actors: [same("tapA"), same("tapB"), arrives], crashes: 0 },
  { fixture, actors: [same("tapA"), separate("tapB"), arrives], crashes: 0 },
  { fixture, actors: [separate("tapA"), separate("tapB"), arrives], crashes: 0 },
  { fixture, actors: [same("tapA", true)], crashes: 1 },
  { fixture, actors: [same("tapA", true), arrives], crashes: 1 },
  { fixture, actors: [same("tapA", true), same("tapB")], crashes: 1 },
]);
