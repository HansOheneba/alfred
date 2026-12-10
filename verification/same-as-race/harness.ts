
import { pairAutomationTransfers, LATE_MS } from "@/lib/bank/automation-transfers";
import { AUTOMATIC_CATEGORY, logAutomatically } from "@/lib/bank/ingest";
import { answerLookalike, findLookalike } from "@/lib/bank/lookalikes";
import { MemoryBankStore, type BankMessage, type BankStore, type NewBankMessage } from "@/lib/bank/store";
import type { UserProfile } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { toMinor } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";

export const OWNER = "42";
const NOW = Date.parse("2026-12-05T10:00:00.000Z");
const minutes = (offset: number) => new Date(NOW + offset * 60_000).toISOString();
const PROFILE: UserProfile = { profileId: OWNER, telegramUserId: 42, spreadsheetId: "unused", currency: "GHS", timezone: "Africa/Accra", preferredName: "", communicationPreference: "concise" };


type Text = Pick<NewBankMessage, "source" | "direction" | "counterparty" | "occurredAt"> & { amount?: string };
export type FixtureName = "same-direction" | "opposite-direction";

const FIXTURES: Record<FixtureName, { E: Text; L: Text; N: Text }> = {
  "same-direction": {
    E: { source: "momo", direction: "out", counterparty: "BANK TRANSFER", occurredAt: minutes(-300) },
    L: { source: "momo", direction: "out", counterparty: "BANK TRANSFER", occurredAt: minutes(-2) },
    N: { source: "absa", direction: "in", counterparty: "KOJO SAMPLE", occurredAt: minutes(0) },
  },
  "opposite-direction": {
    E: { source: "absa", direction: "out", counterparty: "AKUA SAMPLE", occurredAt: minutes(-300) },
    L: { source: "momo", direction: "in", counterparty: "Credit.Inv", occurredAt: minutes(-2) },
    N: { source: "gcb", direction: "out", counterparty: "KOJO SAMPLE", occurredAt: minutes(0) },
  },
};

const row = (text: Text, status: NewBankMessage["status"], hash: string): NewBankMessage => ({
  ownerId: OWNER, channel: "shortcut", externalId: null, kind: "payment", amount: text.amount ?? "25.00", fee: "0.00", currency: "GHS",
  balance: null, raw: `Fictional alert ${hash}`, textHash: hash, status, ...text,
});

export type World = {
  bank: MemoryBankStore; ledger: MemoryFinanceStore;
  ids: { E: string; L: string }; names: Map<string, string>;
  newText: NewBankMessage; nextId: () => string;
  claims: [string, string][];
};

export async function buildWorld(fixture: FixtureName): Promise<World> {
  const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore();
  let sequence = 0;
  const nextId = () => `7a1b2c3d-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const names = new Map<string, string>();
  const ids = {} as World["ids"];
  for (const key of ["E", "L"] as const) {
    const message = (await bank.insertMessage(row(FIXTURES[fixture][key], "needs_label", key)))!;
    await logAutomatically({ bank, ledger, now: new Date(NOW), createId: nextId }, PROFILE, message);
    ids[key] = message.id;
    names.set(message.id, key);
    names.set((await bank.getMessage(OWNER, message.id))!.transactionId!, `${key}'s entry`);
  }
  const open = await findLookalike(bank, OWNER, ids.L);
  if (open?.earlier.length !== 1 || open.earlier[0].id !== ids.E) throw new Error(`Fixture ${fixture}: Chat would not ask about L and E. The harness no longer describes the code.`);
  return { bank, ledger, ids, names, newText: row(FIXTURES[fixture].N, "needs_label", "N"), nextId, claims: [] };
}


const sqlSentAmount = (x: BankMessage, y: BankMessage) => toMinor(x.amount) === toMinor(y.amount) ||
  x.direction === "out" && toMinor(x.fee) > 0 && toMinor(x.amount) - toMinor(x.fee) === toMinor(y.amount) ||
  y.direction === "out" && toMinor(y.fee) > 0 && toMinor(y.amount) - toMinor(y.fee) === toMinor(x.amount);

async function loggedSides(bank: MemoryBankStore, ledger: MemoryFinanceStore, freshIds: string[], windowMs: number): Promise<Map<string, string>> {
  const all = await bank.listMessages(OWNER), entries = await ledger.listTransactions(OWNER);
  const fresh = all.filter((message) => freshIds.includes(message.id));
  const automatic: string[] = Object.values(AUTOMATIC_CATEGORY);
  const rows = all.filter((b) => b.channel === "shortcut" && b.kind === "payment" && b.status === "recorded" &&
    entries.some((t) => t.transactionId === b.transactionId && t.status === "active" && automatic.includes(t.category)) &&
    fresh.some((p) => p.currency === b.currency && p.direction !== b.direction && sqlSentAmount(b, p) && Math.abs(Date.parse(b.occurredAt) - Date.parse(p.occurredAt)) <= windowMs));
  return new Map(rows.map((b) => [b.id, b.transactionId!]));
}

async function ingestNewText(world: World): Promise<void> {
  const { bank, ledger } = world;
  const deps = { bank, ledger, now: new Date(NOW), createId: world.nextId };
  const message = (await bank.insertMessage(world.newText))!;
  world.names.set(message.id, "N");
  const fresh = [message.id];
  const reopened = await loggedSides(bank, ledger, fresh, 10 * 60_000);
  for (const [id, entry] of reopened) {
    await ledger.updateTransaction(OWNER, entry, { status: "deleted" });
    await bank.updateMessage(OWNER, id, { status: "needs_label", transactionId: null });
  }
  const { paired, released } = await pairAutomationTransfers(bank, OWNER, fresh, await loggedSides(bank, ledger, fresh, LATE_MS));
  if (paired.size === 2) world.claims.push([...paired] as [string, string]);
  for (const entry of released) await ledger.updateTransaction(OWNER, entry, { status: "deleted" });
  const current = await bank.getMessage(OWNER, message.id);
  if (current?.status === "needs_label" && current.kind === "payment") await logAutomatically(deps, PROFILE, current);
  for (const [id, entry] of reopened) {
    const now = await bank.getMessage(OWNER, id);
    if (now?.status !== "needs_label") continue;
    await ledger.updateTransaction(OWNER, entry, { status: "active" });
    await bank.updateMessage(OWNER, id, { status: "recorded", transactionId: entry });
  }
  for (const entry of await ledger.listTransactions(OWNER)) if (!world.names.has(entry.transactionId)) world.names.set(entry.transactionId, "N's entry");
}


export type Mutation = {
  name: string;
  breaks: Property;
  rewrite: (call: { store: "bank" | "ledger"; method: string; args: unknown[] }, world: World) => unknown[] | null;
  unlocked?: true;
};

class Scheduler {
  blocked = new Map<string, { label: string; release: () => void }>();
  private settle = new Map<string, () => void>();
  gate(actor: string, label: string): Promise<void> {
    return new Promise((release) => {
      this.blocked.set(actor, { label, release });
      this.settle.get(actor)?.();
    });
  }
  start(actor: string, body: () => Promise<void>): Promise<void> {
    const settled = new Promise<void>((resolve) => this.settle.set(actor, resolve));
    void body().finally(() => this.settle.get(actor)?.());
    return settled;
  }
  step(actor: string): Promise<void> {
    const pending = this.blocked.get(actor)!;
    this.blocked.delete(actor);
    const settled = new Promise<void>((resolve) => this.settle.set(actor, resolve));
    pending.release();
    return settled;
  }
  crash(actor: string) {
    this.blocked.delete(actor);
  }
}

function describeCall(world: World, store: string, method: string, args: unknown[]): string {
  const name = (value: unknown) => typeof value === "string" ? world.names.get(value) ?? value : JSON.stringify(value);
  const shown = args.slice(1).map((value) => typeof value === "object" && value !== null
    ? `{${Object.entries(value).map(([key, item]) => `${key}: ${typeof item === "string" ? name(item) : JSON.stringify(item)}`).join(", ")}}`
    : name(value));
  return `${store}.${method}(${shown.join(", ")})`;
}

function gated<T extends object>(target: T, store: "bank" | "ledger", actor: string, scheduler: Scheduler, world: World, mutation?: Mutation, gate = true): T {
  return new Proxy(target, {
    get(object, property) {
      const value = Reflect.get(object, property) as unknown;
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        if (gate) await scheduler.gate(actor, describeCall(world, store, String(property), args));
        const call = mutation ? mutation.rewrite({ store, method: String(property), args }, world) : args;
        if (!call) return undefined;
        const result = await (value as (...input: unknown[]) => Promise<unknown>).apply(object, call);
        const patch = call[2] as Partial<BankMessage> | undefined;
        if (store === "bank" && property === "updateMessage" && patch?.kind === "transfer_own") world.claims.push([world.ids.L, world.ids.E]);
        return result;
      };
    },
  });
}


export type Actor =
  | { name: string; kind: "tap"; sameOne: boolean; crashable?: boolean }
  | { name: string; kind: "ingest" };
export type Scenario = { fixture: FixtureName; actors: Actor[]; crashes: 0 | 1 };

type Answer = { name: string; sameOne: boolean; result: { text: string; changed: boolean } | null; error?: string };
type Run = { trace: string[]; world: World; answers: Answer[] };

async function runOnce(scenario: Scenario, choose: (count: number) => number, mutation?: Mutation): Promise<Run> {
  const world = await buildWorld(scenario.fixture);
  const scheduler = new Scheduler();
  const trace: string[] = [], answers: Answer[] = [];
  const actors: Actor[] = [];
  const start = async (actor: Actor) => {
    actors.push(actor);
    if (actor.kind === "ingest") {
      await scheduler.start(actor.name, async () => {
        await scheduler.gate(actor.name, "N arrives and is filed (ingestBankMessages, one locked transaction)");
        await ingestNewText(world);
      });
      return;
    }
    const answer: Answer = { name: actor.name, sameOne: actor.sameOne, result: null };
    answers.push(answer);
    const locked = !mutation?.unlocked;
    const bank = gated<BankStore>(world.bank, "bank", actor.name, scheduler, world, mutation, !locked);
    const ledger = gated<FinanceStore>(world.ledger, "ledger", actor.name, scheduler, world, mutation, !locked);
    await scheduler.start(actor.name, async () => {
      if (locked) await scheduler.gate(actor.name, "takes the bank-text lock and settles the answer in one transaction (answerSameAs)");
      try {
        answer.result = await answerLookalike(bank, ledger, OWNER, world.ids.L, actor.sameOne ? world.ids.E : null);
      } catch (error) {
        answer.error = String(error);
      }
    });
  };
  for (const actor of scenario.actors) await start(actor);
  let crashes = scenario.crashes;
  for (;;) {
    type Move = { actor: Actor; crash: false } | { actor: Actor & { kind: "tap" }; crash: true; retry: boolean };
    const moves: Move[] = [];
    for (const actor of actors) {
      if (!scheduler.blocked.has(actor.name)) continue;
      moves.push({ actor, crash: false });
      if (actor.kind === "tap" && actor.crashable && crashes > 0) moves.push({ actor, crash: true, retry: false }, { actor, crash: true, retry: true });
    }
    if (moves.length === 0) break;
    const move = moves[choose(moves.length)];
    const label = scheduler.blocked.get(move.actor.name)!.label;
    if (!move.crash) {
      trace.push(`${move.actor.name}: ${label}`);
      await scheduler.step(move.actor.name);
      continue;
    }
    crashes -= 1;
    trace.push(`${move.actor.name} dies before ${label}, and never resumes`);
    scheduler.crash(move.actor.name);
    answers.find((answer) => answer.name === move.actor.name)!.error = "crashed";
    if (move.retry) {
      trace.push(`${move.actor.name}-retry: the person taps ${move.actor.sameOne ? "Same one" : "Separate payment"} again`);
      await start({ name: `${move.actor.name}-retry`, kind: "tap", sameOne: move.actor.sameOne });
    }
  }
  for (const answer of answers) if (answer.result) trace.push(`(${answer.sameOne ? "Same one" : "Separate payment"} tap replied: "${answer.result.text}")`);
  return { trace, world, answers };
}


export type Property = "consistency" | "count-once" | "own-money" | "one-other-side";

export const PROPERTIES: Record<Property, string> = {
  "consistency": "Every bank message's transactionId and feeTransactionId point to an active ledger entry, and every active entry made from a bank text is referenced by exactly one message.",
  "count-once": "After a Same one tap completes, the payment counts once (opposite sides: both become own money); with only Separate payment, both stay counted. A side the new text proved is own money counts zero.",
  "own-money": "A text that ends as own money (transfer_own/transfer) has no active entry of its own.",
  "one-other-side": "A text that ends as own money is the other side of at most one other own-money text.",
};

async function violations(scenario: Scenario, run: Run): Promise<{ property: Property; detail: string }[]> {
  const { world, answers } = run;
  const found: { property: Property; detail: string }[] = [];
  const messages = await world.bank.listMessages(OWNER), entries = await world.ledger.listTransactions(OWNER);
  const name = (id: string) => world.names.get(id) ?? id;
  const own = (message?: BankMessage) => message?.kind === "transfer_own" && message.status === "transfer";
  const active = (id: string) => entries.some((entry) => entry.transactionId === id && entry.status === "active");

  for (const message of messages) for (const id of [message.transactionId, message.feeTransactionId]) {
    if (id && !active(id)) found.push({ property: "consistency", detail: `${name(message.id)} (${message.status}) points to ${name(id)}, which is ${entries.some((entry) => entry.transactionId === id) ? "deleted" : "missing"}` });
  }
  for (const entry of entries.filter((item) => item.status === "active" && item.sourceUpdateId.startsWith("bank:"))) {
    const holders = messages.filter((message) => message.transactionId === entry.transactionId || message.feeTransactionId === entry.transactionId);
    if (holders.length !== 1) found.push({ property: "consistency", detail: `${name(entry.transactionId)} is active but referenced by ${holders.length} messages` });
  }

  const E = messages.find((message) => message.id === world.ids.E), L = messages.find((message) => message.id === world.ids.L);
  const counted = entries.filter((entry) => entry.status === "active" && [`bank:${world.ids.E}`, `bank:${world.ids.L}`].includes(entry.sourceUpdateId)).length;
  const ownSides = [E, L].filter(own).length;
  const sameDone = answers.some((answer) => answer.sameOne && answer.result?.changed);
  const separateOnly = scenario.actors.every((actor) => actor.kind !== "tap" || !actor.sameOne);
  if (sameDone && scenario.fixture === "same-direction" && counted !== (ownSides ? 0 : 1)) found.push({ property: "count-once", detail: `Same one was answered, yet ${counted} entries from E and L are active` });
  if (sameDone && scenario.fixture === "opposite-direction" && ownSides !== 2) found.push({ property: "count-once", detail: `Same one was answered, yet E is ${E?.kind}/${E?.status} and L is ${L?.kind}/${L?.status}` });
  if (separateOnly && counted !== 2 - ownSides) found.push({ property: "count-once", detail: `only Separate payment was tapped, yet ${counted} entries from E and L are active` });

  for (const message of messages.filter(own)) {
    const live = entries.filter((entry) => entry.status === "active" && (entry.transactionId === message.transactionId || entry.sourceUpdateId === `bank:${message.id}`));
    if (live.length) found.push({ property: "own-money", detail: `${name(message.id)} is own money but ${live.map((entry) => name(entry.transactionId)).join(", ")} still counts` });
  }

  for (const message of messages.filter(own)) {
    const partners = new Set(world.claims.filter((pair) => pair.includes(message.id)).map(([a, b]) => a === message.id ? b : a).filter((id) => own(messages.find((item) => item.id === id))));
    if (partners.size > 1) found.push({ property: "one-other-side", detail: `${name(message.id)} is the other side of both ${[...partners].map(name).join(" and ")}` });
  }
  return found;
}


export type Counterexample = { detail: string; steps: string[] };
export type Result = { runs: number; violated: Map<Property, Counterexample> };

export async function explore(scenario: Scenario, mutation?: Mutation): Promise<Result> {
  const violated = new Map<Property, Counterexample>();
  let prefix: number[] = [], runs = 0;
  for (;;) {
    const counts: number[] = [];
    const run = await runOnce(scenario, (count) => {
      const index = counts.length;
      counts.push(count);
      return index < prefix.length ? prefix[index] : 0;
    }, mutation);
    runs += 1;
    for (const { property, detail } of await violations(scenario, run)) {
      const known = violated.get(property);
      if (!known || run.trace.length < known.steps.length) violated.set(property, { detail, steps: run.trace });
    }
    const taken = counts.map((_, index) => index < prefix.length ? prefix[index] : 0);
    let index = counts.length - 1;
    while (index >= 0 && taken[index] + 1 >= counts[index]) index -= 1;
    if (index < 0) return { runs, violated };
    prefix = [...taken.slice(0, index), taken[index] + 1];
  }
}

export const describeScenario = (scenario: Scenario) =>
  `${scenario.fixture}: ${scenario.actors.map((actor) => actor.kind === "ingest" ? "N arrives" : `${actor.sameOne ? "Same one" : "Separate payment"}${actor.crashable ? " (may crash)" : ""}`).join(" + ")}`;
