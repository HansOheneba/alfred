import type { BankMessage } from "@/lib/bank/store";
import { ownBalancePaidOut } from "@/lib/bank/parse";
import { placeName } from "@/lib/bank/source-name";
import type { TransferRow } from "../analytics";
import { toMinor } from "../money";
import type { AccountingState } from "./types";

const LATE_MS = 24 * 3_600_000;

const carries = (outgoing: BankMessage, incoming: BankMessage) => outgoing.currency === incoming.currency && toMinor(incoming.amount) > 0 &&
  (toMinor(outgoing.amount) === toMinor(incoming.amount) || toMinor(outgoing.fee) > 0 && toMinor(outgoing.amount) - toMinor(outgoing.fee) === toMinor(incoming.amount));
const apart = (a: BankMessage, b: BankMessage) => Math.abs(Date.parse(a.occurredAt) - Date.parse(b.occurredAt));

export function transferRows(messages: readonly BankMessage[] | undefined, state: AccountingState): TransferRow[] {
  const movements = new Map(state.movements.filter((row) => row.ownerId === state.ownerId && row.sourceKind === "bank" && !row.sourceMissing).map((row) => [row.sourceId, row]));
  const sides = (messages ?? []).filter((message) => message.ownerId === state.ownerId && message.kind === "transfer_own" && message.status === "transfer" && movements.get(message.id)?.status === "transfer");
  const pairs: { outgoing: BankMessage; incoming: BankMessage; gap: number }[] = [];
  for (const outgoing of sides) for (const incoming of sides) {
    if (outgoing.direction !== "out" || incoming.direction !== "in" || !carries(outgoing, incoming)) continue;
    const gap = apart(outgoing, incoming);
    if (gap <= LATE_MS) pairs.push({ outgoing, incoming, gap });
  }
  pairs.sort((a, b) => a.gap - b.gap || a.outgoing.id.localeCompare(b.outgoing.id) || a.incoming.id.localeCompare(b.incoming.id));
  const joined = new Set<string>(), rows: TransferRow[] = [];
  const row = (shown: BankMessage, minor: number, from: string, to: string): TransferRow => ({
    id: `transfer:${shown.id}`, date: movements.get(shown.id)!.date, type: "transfer", minor, amount: (minor / 100).toFixed(2), currency: shown.currency,
    category: "", description: `${from} to ${to}`, paymentMethod: "", from, to, occurredAt: shown.occurredAt,
  });
  for (const { outgoing, incoming } of pairs) {
    if (joined.has(outgoing.id) || joined.has(incoming.id)) continue;
    joined.add(outgoing.id); joined.add(incoming.id);
    rows.push(row(outgoing, toMinor(incoming.amount), placeName(outgoing.source, outgoing.counterparty), placeName(incoming.source, incoming.counterparty)));
  }
  for (const side of sides) {
    if (joined.has(side.id) || toMinor(side.amount) <= 0) continue;
    const here = placeName(side.source);
    rows.push(side.direction === "out" ? row(side, toMinor(side.amount), here, "another account") : row(side, toMinor(side.amount), ownBalancePaidOut(side.raw) ?? "Another account", here));
  }
  return rows;
}
