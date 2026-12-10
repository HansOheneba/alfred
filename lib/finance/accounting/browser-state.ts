import type { AccountingData, AccountingState } from "./types";

const OMITTED: AccountingData = { accounts: [], movements: [], snapshots: [], transfers: [], settlements: [] };

export function browserAccountingState(state: AccountingState): AccountingState {
  return { ...state, audit: state.audit.map((entry) => ({ ...entry, before: OMITTED })) };
}
