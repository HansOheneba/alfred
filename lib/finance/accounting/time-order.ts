import type { ActivityRow } from "../analytics";
import type { AccountingState } from "./types";

export function inTimeOrder<Row extends ActivityRow>(rows: Row[], state: AccountingState): Row[] {
  const times = new Map<string, number>();
  for (const movement of state.movements) {
    if (movement.status === "duplicate" || movement.sourceMissing) continue;
    const at = Date.parse(movement.occurredAt ?? movement.loggedAt ?? "");
    if (Number.isNaN(at)) continue;
    for (const id of [movement.legacyTransactionId, movement.feeTransactionId, `accounting:${movement.id}`, `accounting-fee:${movement.id}`, `accounting-tax:${movement.id}`, `transfer:${movement.sourceId}`]) {
      if (id) times.set(id, at);
    }
  }
  return [...rows].sort((left, right) => (times.get(left.id) ?? 0) - (times.get(right.id) ?? 0));
}
