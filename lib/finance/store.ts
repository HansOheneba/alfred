import type {
  BudgetRecord,
  CategoryRecord,
  PendingActionRecord,
  ProcessedUpdateRecord,
  SavingsGoalRecord,
  TransactionChanges,
  TransactionRecord,
} from "@/lib/finance/types";
import type { accountBalances } from "@/lib/finance/accounting/accounts";
import type { AttentionSummary } from "@/lib/finance/accounting/types";
import type { buildAccountingView } from "@/lib/finance/accounting/view";

export type NewProcessedUpdate = Omit<ProcessedUpdateRecord, "rowNumber">;
export type NewTransaction = Omit<TransactionRecord, "rowNumber">;
export type NewBudget = Omit<BudgetRecord, "rowNumber">;
export type NewCategory = Omit<CategoryRecord, "rowNumber">;
export type BudgetSnapshot = Pick<BudgetRecord, "period" | "category" | "amount" | "currency" | "updatedAt">;
export type NewSavingsGoal = Omit<SavingsGoalRecord, "rowNumber">;
export type NewPendingAction = Omit<PendingActionRecord, "rowNumber">;

export interface FinanceStore {
  ensureReady(): Promise<void>;
  findProcessedUpdates(updateId: string): Promise<ProcessedUpdateRecord[]>;
  latestCompletedUpdates(userId: string, limit: number): Promise<ProcessedUpdateRecord[]>;
  appendProcessedUpdate(row: NewProcessedUpdate): Promise<ProcessedUpdateRecord>;
  updateProcessedUpdate(
    rowNumber: number,
    patch: Partial<Omit<ProcessedUpdateRecord, "rowNumber" | "updateId">>,
  ): Promise<ProcessedUpdateRecord>;
  listTransactions(userId: string): Promise<TransactionRecord[]>;
  listReportTransactions?(userId:string):Promise<TransactionRecord[]>;
  readReporting?(userId:string):Promise<{transactions:TransactionRecord[];attention:AttentionSummary|null}>;
  getAccountBalances?(userId:string,currency:string):Promise<ReturnType<typeof accountBalances>|null>;
  listLinkedLoans?(userId:string):Promise<ReturnType<typeof buildAccountingView>["loans"]>;
  findTransactionsBySource(userId: string, sourceUpdateId: string): Promise<TransactionRecord[]>;
  appendTransaction(row: NewTransaction): Promise<TransactionRecord>;
  updateTransaction(
    userId: string,
    transactionId: string,
    patch: Partial<TransactionChanges> & { status?: TransactionRecord["status"] },
  ): Promise<TransactionRecord>;
  listBudgets(userId: string): Promise<BudgetRecord[]>;
  listCategories?(userId: string): Promise<CategoryRecord[]>;
  createCategory?(row: NewCategory, budget?: NewBudget): Promise<CategoryRecord>;
  removeCategory?(userId: string, categoryId: string, moveTo: string, now: string): Promise<{ moved: number } | null>;
  saveBudget(row: NewBudget): Promise<BudgetRecord>;
  deleteBudget(userId: string, budgetId: string, expected?: BudgetSnapshot): Promise<boolean>;
  listSavingsGoals(userId: string): Promise<SavingsGoalRecord[]>;
  appendSavingsGoal(row: NewSavingsGoal): Promise<SavingsGoalRecord>;
  updateSavingsGoal(
    userId: string,
    goalId: string,
    patch: Partial<
      Pick<SavingsGoalRecord, "currentAmount" | "targetAmount" | "targetDate" | "status" | "name">
    >,
  ): Promise<SavingsGoalRecord>;
  listPendingActions(userId: string): Promise<PendingActionRecord[]>;
  getPendingAction(actionId: string, ownerId?: string): Promise<PendingActionRecord | null>;
  appendPendingAction(row: NewPendingAction): Promise<PendingActionRecord>;
  updatePendingAction(
    actionId: string,
    patch: Partial<Pick<PendingActionRecord, "status" | "payloadJson">>,
    ownerId?: string,
  ): Promise<PendingActionRecord>;
}

export async function readReportingTransactions(store:FinanceStore,userId:string):Promise<TransactionRecord[]> {
  if (store.readReporting) return (await store.readReporting(userId)).transactions;
  return store.listReportTransactions ? store.listReportTransactions(userId) : store.listTransactions(userId);
}

export async function readReporting(store:FinanceStore,userId:string):Promise<{transactions:TransactionRecord[];attention:AttentionSummary|null}> {
  return store.readReporting ? store.readReporting(userId) : { transactions:await readReportingTransactions(store,userId), attention:null };
}
