export type MovementStatus = "confirmed" | "review" | "hold" | "transfer" | "duplicate" | "excluded";
export type FinancialAccount = { id: string; label: string; provider: string; currency: string; includeInCash: boolean; createdAt: string };
export type CashMovement = {
  id: string; ownerId: string; accountId: string | null; direction: "in" | "out" | "internal"; status: MovementStatus;
  amountMinor: number; feeMinor: number; taxMinor?: number; currency: string; date: string; occurredAt: string | null;
  description: string; category: string; sourceId: string; sourceKind: "bank" | "transaction" | "manual"; sourceFingerprint: string;
  legacyTransactionId: string | null; feeTransactionId: string | null; legacyClassification: null | "refund" | "loan";
  reportedBalanceMinor?: number | null; reportedBalanceBeforeMinor?: number | null; sourceText?: string; sourceLabel?: string;
  sourceStatus?: MovementStatus;
  sourceCategory?: string;
  categoryOrigin?: "manual" | "account_rule" | "source";
  appliedRuleId?: string;
  ruleConflict?: boolean;
  sourceMissing?: boolean;
  automaticTransferStale?: boolean;
  confirmedFeeMinor?: number;
  loggedAt?: string;
  importProvenance?: { namespace: string; sourceId: string; sourceFingerprint?: string };
};
export type BalanceSnapshot = { id: string; accountId: string; balanceMinor: number; occurredAt: string; sourceId: string; sourceMovementId: string | null; sourceFingerprint?: string };
export type MovementReference = { movementId: string; sourceFingerprint: string };
export type TransferLink = { id: string; outgoing: MovementReference; incoming: MovementReference; createdAt: string;
  automatic?: { version: 1; pairedRevision: number;
    outgoing: { movementStatus: MovementStatus; bankStatus: "needs_label" | "transfer"; bankKind: "payment" | "transfer_own" };
    incoming: { movementStatus: MovementStatus; bankStatus: "needs_label" | "transfer"; bankKind: "payment" | "transfer_own" } };
};
export type SettlementReturn = MovementReference & { principalMinor: number };
export type SettlementLink = { id: string; kind: "refund" | "loan"; original: MovementReference; returns: SettlementReturn[]; createdAt: string };
export type AccountingData = { accounts: FinancialAccount[]; movements: CashMovement[]; snapshots: BalanceSnapshot[]; transfers: TransferLink[]; settlements: SettlementLink[]; transferRejections?: string[] };
export type AccountingAudit = { id: string; requestId: string; action: string; actionFingerprint: string; at: string; revision: number; before: AccountingData };
export type AccountingState = AccountingData & { ownerId: string; revision: number; audit: AccountingAudit[] };
type Command = { expectedRevision: number; requestId: string };
export type AccountingAction = Command & (
  | { type: "create_account"; account: Omit<FinancialAccount,"createdAt"> }
  | { type: "update_account"; accountId: string; changes: Partial<Pick<FinancialAccount,"label" | "provider" | "includeInCash">> }
  | { type: "assign_movement"; movement: MovementReference; accountId: string }
  | { type: "classify_movement"; movement: MovementReference; status: "confirmed" | "review" | "hold" | "duplicate" | "excluded"; category?: string }
  | { type: "classify_movements"; movements: MovementReference[]; status: "confirmed" | "duplicate" | "excluded"; category?: string }
  | { type: "record_snapshot"; snapshot: BalanceSnapshot }
  | { type: "pair_transfer"; id: string; outgoing: MovementReference; incoming: MovementReference }
  | { type: "unpair_transfer"; transferId: string }
  | { type: "save_settlement"; settlement: Omit<SettlementLink,"createdAt"> }
  | { type: "delete_settlement"; settlementId: string }
  | { type: "undo" }
);
export class AccountingError extends Error {
  constructor(message: string, public readonly code: "validation" | "stale" | "ownership" | "not_found" | "conflict" = "validation") { super(message); this.name = "AccountingError"; }
}
export function emptyAccountingState(ownerId: string): AccountingState { return { ownerId,revision:0,accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],audit:[] }; }

export function needsAttention(movement: Pick<CashMovement, "accountId" | "status">): boolean {
  return !movement.accountId || movement.status === "review" || movement.status === "hold";
}

export type AttentionSummary = { total: number; review: number; unassigned: number; hold: number };
export function attentionSummary(movements: Pick<CashMovement, "accountId" | "status">[]): AttentionSummary {
  const rows = movements.filter(needsAttention);
  return {
    total: rows.length,
    review: rows.filter((row) => row.status === "review").length,
    unassigned: rows.filter((row) => !row.accountId).length,
    hold: rows.filter((row) => row.status === "hold").length,
  };
}
