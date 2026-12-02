import { isCategoryIcon, isCategoryTone } from "@/lib/finance/category-style";
import type { SupabaseSettings } from "@/lib/config";
import { attentionSummary } from "@/lib/finance/accounting/types";
import { AuthError, DatabaseError, SheetsError } from "@/lib/errors";
import { canonicalizeAmount } from "@/lib/finance/money";
import { validCategoryBudget, validateCategoryName } from "@/lib/finance/categories";
import type { FinanceStore } from "@/lib/finance/store";
import type {
  PendingActionRecord,
  CategoryRecord,
  PendingStatus,
  ProcessedStatus,
  ProcessedUpdateRecord,
  SavingsGoalRecord,
  TransactionChanges,
  TransactionRecord,
  TransactionStatus,
  TransactionType,
} from "@/lib/finance/types";
import { query } from "@/lib/supabase/connection";

type CategoryRow = { id: string; category_id: string; owner_id: string; name: string; type: TransactionType; created_at: Date; icon?: string | null; tone?: string | null };
function categoryFrom(row: CategoryRow): CategoryRecord {
  return { categoryId: row.category_id, userId: row.owner_id, name: row.name, type: row.type, createdAt: iso(row.created_at), rowNumber: Number(row.id), icon: row.icon ?? null, tone: row.tone ?? null };
}

type TransactionRow = {
  id: string;
  transaction_id: string;
  created_at: Date;
  transaction_date: string;
  user_id: string;
  type: TransactionType;
  amount: string;
  currency: string;
  category: string;
  description: string;
  payment_method: string;
  notes: string;
  status: TransactionStatus;
  updated_at: Date;
  source_update_id: string;
};

/** A transaction amount; chip-ins toward a bill are negative expenses. */
function signedMoney(value: string): string {
  return value.trim().startsWith("-") ? `-${money(value.trim().slice(1))}` : money(value);
}

function money(value: string, allowZero = false): string {
  const canonical = canonicalizeAmount(value, { allowZero });
  if (!canonical) throw new DatabaseError("The ledger returned an amount that could not be read.");
  return canonical;
}

type ProcessedRow = {
  id: string;
  update_id: string;
  user_id: string;
  status: ProcessedStatus;
  result_reference: string;
  processed_at: Date;
};

function processedFrom(row: ProcessedRow): ProcessedUpdateRecord {
  return {
    updateId: row.update_id,
    userId: row.user_id,
    status: row.status,
    resultReference: row.result_reference,
    processedAt: iso(row.processed_at),
    rowNumber: Number(row.id),
  };
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Preserve PostgreSQL's sub-millisecond version for exact confirmation guards. */
function preciseIso(value: Date | string, raw?: string): string {
  const canonical = iso(value);
  const fraction = raw?.match(/\.(\d+)(?:Z|[+-]\d{2}(?::?\d{2})?)$/)?.[1];
  return fraction && /[1-9]/.test(fraction.slice(3)) ? canonical.replace(/\.\d{3}Z$/, `.${fraction.padEnd(3, "0")}Z`) : canonical;
}

function transactionFrom(row: TransactionRow): TransactionRecord {
  return {
    transactionId: row.transaction_id,
    createdAt: iso(row.created_at),
    transactionDate: row.transaction_date,
    userId: row.user_id,
    type: row.type,
    amount: signedMoney(row.amount),
    currency: row.currency.trim(),
    category: row.category,
    description: row.description,
    paymentMethod: row.payment_method,
    notes: row.notes,
    status: row.status,
    updatedAt: iso(row.updated_at),
    sourceUpdateId: row.source_update_id,
    rowNumber: Number(row.id),
  };
}

/** Raw immutable source rows for the accounting adapter; callers normally want listTransactions. */
export async function listRawTransactions(settings:SupabaseSettings,userId:string):Promise<TransactionRecord[]> {
  const rows = await query<TransactionRow>(settings,`select id, transaction_id, created_at, transaction_date::text, coalesce(owner_id::text, user_id) as user_id, type, amount::text, currency,
    category, description, payment_method, notes, status, updated_at, source_update_id
    from public.transactions where owner_id = $1::uuid order by transaction_date, id`,[userId]);
  return rows.map(transactionFrom);
}

export function createSupabaseFinanceStore(settings: SupabaseSettings): FinanceStore {
  async function categoriesReady(): Promise<boolean> {
    return (await query<{ ready: boolean }>(settings, "select to_regclass('public.custom_categories') is not null as ready"))[0]?.ready === true;
  }
  /** Icons and colours arrive in a later migration; until it runs, categories keep the look picked from their name. */
  async function categoryStyleReady(): Promise<boolean> {
    return (await query<{ ready: boolean }>(settings,
      "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='custom_categories' and column_name='tone') as ready"))[0]?.ready === true;
  }
  async function readReporting(userId:string) {
    const { loadAccountingReadModel }=await import("@/lib/finance/accounting/persisted-store");
    // The accounting read fetches raw rows inside its source-version boundary,
    // and supplies the same raw fallback when the accounting schema is absent.
    const accounting=await loadAccountingReadModel(settings,userId);
    if (accounting.availability !== "ready") return { transactions:accounting.rawTransactions, attention:null };
    const { projectAccountingTransactions }=await import("@/lib/finance/accounting/view");
    return { transactions:projectAccountingTransactions(accounting.rawTransactions,accounting.state), attention:attentionSummary(accounting.state.movements) };
  }
  return {
    async ensureReady() {
      const rows = await query<{ ready: boolean }>(
        settings,
        "select to_regclass('public.transactions') is not null as ready",
      );
      if (!rows[0]?.ready) {
        throw new DatabaseError("The ledger tables are not ready. Run the database migration.");
      }
    },

    async findProcessedUpdates(updateId) {
      const rows = await query<ProcessedRow>(
        settings,
        `select id, update_id, user_id, status, result_reference, processed_at
         from public.processed_updates
         where update_id = $1
         order by id`,
        [updateId],
      );
      return rows.map(processedFrom);
    },

    async latestCompletedUpdates(userId, limit) {
      const rows = await query<ProcessedRow>(
        settings,
        `select id, update_id, user_id, status, result_reference, processed_at
         from public.processed_updates
         where user_id = $1 and status = 'completed'
         order by id desc
         limit $2`,
        [userId, limit],
      );
      return rows.map(processedFrom);
    },

    async appendProcessedUpdate(row) {
      const inserted = await query<{ id: string }>(
        settings,
        `insert into public.processed_updates (update_id, user_id, owner_id, status, result_reference, processed_at)
         values ($1, $2::text, $2::text::uuid, $3, $4, $5)
         returning id`,
        [row.updateId, row.userId, row.status, row.resultReference, row.processedAt],
      );
      const id = inserted[0]?.id;
      if (!id) throw new DatabaseError("The ledger did not confirm the update claim.");
      return { ...row, rowNumber: Number(id) };
    },

    async updateProcessedUpdate(rowNumber, patch) {
      const current = await query<ProcessedRow>(settings, "select id, update_id, user_id, status, result_reference, processed_at from public.processed_updates where id = $1", [
        rowNumber,
      ]);
      const row = current[0];
      if (!row) throw new SheetsError("missing_row", "Processed update row was not found.");
      const next: ProcessedUpdateRecord = {
        updateId: row.update_id,
        userId: patch.userId ?? row.user_id,
        status: patch.status ?? row.status,
        resultReference: patch.resultReference ?? row.result_reference,
        processedAt: patch.processedAt ?? iso(row.processed_at),
        rowNumber,
      };
      await query(
        settings,
        `update public.processed_updates
         set user_id = $2::text, owner_id = $2::text::uuid, status = $3, result_reference = $4, processed_at = $5
         where id = $1`,
        [rowNumber, next.userId, next.status, next.resultReference, next.processedAt],
      );
      return next;
    },

    async listTransactions(userId) {
      return listRawTransactions(settings,userId);
    },

    async listReportTransactions(userId) {
      return (await readReporting(userId)).transactions;
    },

    readReporting,

    async getAccountBalances(userId,currency) {
      const {loadAccountingState}=await import("@/lib/finance/accounting/persisted-store");
      const result=await loadAccountingState(settings,userId);
      if(result.availability!=="ready") return null;
      const {accountBalances}=await import("@/lib/finance/accounting/accounts");
      return accountBalances(result.state,currency);
    },

    async listLinkedLoans(userId) {
      const {loadAccountingState}=await import("@/lib/finance/accounting/persisted-store");
      const result=await loadAccountingState(settings,userId);
      if(result.availability!=="ready") return [];
      const {validateSettlements}=await import("@/lib/finance/accounting/settlements");
      return validateSettlements(result.state).valid.filter((item) => item.link.kind==="loan").map((item) => ({settlementId:item.link.id,originalMovementId:item.original.id,description:item.original.description,currency:item.original.currency,principalMinor:item.original.amountMinor,returnedMinor:item.returnedMinor,outstandingMinor:item.outstandingMinor}));
    },

    async findTransactionsBySource(userId, sourceUpdateId) {
      const rows = await query<TransactionRow>(
        settings,
        `select id, transaction_id, created_at, transaction_date::text, coalesce(owner_id::text, user_id) as user_id, type, amount::text, currency,
                category, description, payment_method, notes, status, updated_at, source_update_id
         from public.transactions
         where owner_id = $1::uuid and source_update_id = $2`,
        [userId, sourceUpdateId],
      );
      return rows.map(transactionFrom);
    },

    async appendTransaction(row) {
      const inserted = await query<{ id: string }>(
        settings,
        `insert into public.transactions (
           transaction_id, created_at, transaction_date, user_id, owner_id, type, amount, currency, category,
           description, payment_method, notes, status, updated_at, source_update_id
         ) values ($1,$2,$3,$4::text,$4::text::uuid,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         returning id`,
        [
          row.transactionId,
          row.createdAt,
          row.transactionDate,
          row.userId,
          row.type,
          row.amount,
          row.currency,
          row.category,
          row.description,
          row.paymentMethod,
          row.notes,
          row.status,
          row.updatedAt,
          row.sourceUpdateId,
        ],
      );
      const id = inserted[0]?.id;
      if (!id) throw new DatabaseError("The ledger did not confirm the transaction.");
      return { ...row, rowNumber: Number(id) };
    },

    async updateTransaction(userId, transactionId, patch) {
      const current = await query<TransactionRow>(
        settings,
        `select id, transaction_id, created_at, transaction_date::text, coalesce(owner_id::text, user_id) as user_id, type, amount::text, currency,
                category, description, payment_method, notes, status, updated_at, source_update_id
         from public.transactions
         where transaction_id = $1`,
        [transactionId],
      );
      const row = current[0];
      if (!row || row.user_id !== userId) throw new AuthError();
      const next = applyTransactionPatch(transactionFrom(row), patch);
      await query(
        settings,
        `update public.transactions
         set amount = $3, category = $4, description = $5, transaction_date = $6, type = $7, status = $8, updated_at = $9, payment_method = $10
         where transaction_id = $1 and owner_id = $2::uuid`,
        [
          transactionId,
          userId,
          next.amount,
          next.category,
          next.description,
          next.transactionDate,
          next.type,
          next.status,
          next.updatedAt,
          next.paymentMethod,
        ],
      );
      return next;
    },

    async listCategories(userId) {
      // An additive migration must not take existing fixed-category paths offline before rollout.
      if (!await categoriesReady()) return [];
      const style = await categoryStyleReady() ? ", icon, tone" : "";
      return (await query<CategoryRow>(settings,
        `select id, category_id, owner_id::text, name, type, created_at${style} from public.custom_categories where owner_id=$1::uuid order by id`,
        [userId])).map(categoryFrom);
    },

    async removeCategory(userId, categoryId, moveTo, now) {
      if (!await categoriesReady()) return null;
      // One statement, so the category never goes while its payments or budgets still carry its name.
      const rows = await query<{ moved: string }>(settings, `with gone as (
          delete from public.custom_categories where owner_id=$1::uuid and category_id=$2 returning name, type
        ), moved as (
          update public.transactions t set category=$3, updated_at=$4::timestamptz from gone
          where coalesce(t.owner_id::text, t.user_id)=$1::uuid::text and t.type=gone.type and t.category=gone.name returning t.id
        ), dropped as (
          delete from public.budgets b using gone
          where gone.type='expense' and b.owner_id=$1::uuid and b.category=gone.name
            and exists(select 1 from public.budgets kept where kept.owner_id=$1::uuid and kept.category=$3 and kept.period=b.period and kept.currency=b.currency)
          returning b.id
        ), carried as (
          update public.budgets b set category=$3, updated_at=$4::timestamptz from gone
          where gone.type='expense' and b.owner_id=$1::uuid and b.category=gone.name
            and not exists(select 1 from public.budgets kept where kept.owner_id=$1::uuid and kept.category=$3 and kept.period=b.period and kept.currency=b.currency)
          returning b.id
        ) select (select count(*) from moved)::text as moved from gone`, [userId, categoryId, moveTo, now]);
      return rows[0] ? { moved: Number(rows[0].moved) } : null;
    },

    async createCategory(row, budget) {
      const validated = validateCategoryName(row.name, row.type);
      if (!validated.ok) throw new DatabaseError(validated.message);
      if (budget && !validCategoryBudget(row, validated.name, budget)) throw new AuthError("The category budget is invalid. Nothing was changed.");
      if (!await categoriesReady()) throw new DatabaseError("Custom categories are not ready. Nothing was changed.");
      const values: unknown[] = [row.categoryId, row.userId, validated.name, row.type, row.createdAt];
      const styled = (isCategoryIcon(row.icon) || isCategoryTone(row.tone)) && await categoryStyleReady();
      // One statement owns both writes. A budget failure rolls the category insert back too.
      // A case-insensitive conflict returns the original spelling and identity, including across concurrent requests.
      const categorySql = styled ? `with saved_category as (
        insert into public.custom_categories as existing (category_id,owner_id,name,type,created_at,icon,tone)
        values ($1,$2::uuid,$3,$4,$5,$6,$7)
        on conflict (owner_id,type,lower(name)) do update set name=existing.name
        returning id,category_id,owner_id::text,name,type,created_at,icon,tone
      )` : `with saved_category as (
        insert into public.custom_categories as existing (category_id,owner_id,name,type,created_at)
        values ($1,$2::uuid,$3,$4,$5)
        on conflict (owner_id,type,lower(name)) do update set name=existing.name
        returning id,category_id,owner_id::text,name,type,created_at
      )`;
      if (styled) values.push(isCategoryIcon(row.icon) ? row.icon : null, isCategoryTone(row.tone) ? row.tone : null);
      let sql = `${categorySql} select * from saved_category`;
      if (budget) {
        const at = values.length;
        const n = (offset: number) => `$${at + offset}`;
        values.push(budget.budgetId, budget.period, budget.amount, budget.currency, budget.createdAt, budget.updatedAt);
        sql = `${categorySql}, saved_budget as (
          insert into public.budgets (budget_id,user_id,owner_id,period,category,amount,currency,created_at,updated_at)
          select ${n(1)},$2::text,$2::uuid,${n(2)},name,${n(3)}::numeric,${n(4)},${n(5)}::timestamptz,${n(6)}::timestamptz from saved_category
          returning id
        ) select * from saved_category`;
      }
      const saved = await query<CategoryRow>(settings, sql, values);
      if (!saved[0]) throw new DatabaseError("The ledger did not confirm the category.");
      return categoryFrom(saved[0]);
    },

    async listBudgets(userId) {
      const rows = await query<{
        id: string;
        budget_id: string;
        user_id: string;
        period: string;
        category: string;
        amount: string;
        currency: string;
        created_at: Date;
        updated_at: Date;
        updated_at_precise?: string;
      }>(
        settings,
        `select id, budget_id, coalesce(owner_id::text, user_id) as user_id, period, category, amount::text, currency, created_at, updated_at, updated_at::text as updated_at_precise
         from public.budgets where owner_id = $1::uuid order by id`,
        [userId],
      );
      return rows.map((row) => ({
        budgetId: row.budget_id,
        userId: row.user_id,
        period: row.period,
        category: row.category,
        amount: money(row.amount, true),
        currency: row.currency.trim(),
        createdAt: iso(row.created_at),
        updatedAt: preciseIso(row.updated_at, row.updated_at_precise),
        rowNumber: Number(row.id),
      }));
    },

    async saveBudget(row) {
      const saved = await query<{ id: string; created_at: Date }>(
        settings,
        `insert into public.budgets (budget_id, user_id, owner_id, period, category, amount, currency, created_at, updated_at)
         values ($1,$2::text,$2::text::uuid,$3,$4,$5,$6,$7,$8)
         on conflict (owner_id, period, category, currency)
         do update set amount = excluded.amount, user_id = excluded.user_id, updated_at = excluded.updated_at
         returning id, created_at`,
        [row.budgetId, row.userId, row.period, row.category, row.amount, row.currency, row.createdAt, row.updatedAt],
      );
      const id = saved[0]?.id;
      if (!id) throw new DatabaseError("The ledger did not confirm the budget.");
      return { ...row, createdAt: iso(saved[0].created_at), rowNumber: Number(id) };
    },

    async deleteBudget(userId, budgetId, expected) {
      const rows = await query<{ id: string }>(
        settings,
        `delete from public.budgets where owner_id = $1::uuid and budget_id = $2
          ${expected ? "and period=$3 and category=$4 and amount=$5::numeric and currency=$6 and updated_at=$7::timestamptz" : ""} returning id`,
        expected ? [userId, budgetId, expected.period, expected.category, expected.amount, expected.currency, expected.updatedAt] : [userId, budgetId],
      );
      return rows.length > 0;
    },

    async listSavingsGoals(userId) {
      const rows = await query<{
        id: string;
        goal_id: string;
        user_id: string;
        name: string;
        target_amount: string;
        current_amount: string;
        currency: string;
        target_date: string;
        status: SavingsGoalRecord["status"];
        created_at: Date;
        updated_at: Date;
      }>(
        settings,
        `select id, goal_id, coalesce(owner_id::text, user_id) as user_id, name, target_amount::text, current_amount::text, currency, target_date,
                status, created_at, updated_at
         from public.savings_goals
         where owner_id = $1::uuid and status <> 'deleted'
         order by id`,
        [userId],
      );
      return rows.map((row) => goalFrom(row));
    },

    async appendSavingsGoal(row) {
      const inserted = await query<{ id: string }>(
        settings,
        `insert into public.savings_goals (
           goal_id, user_id, owner_id, name, target_amount, current_amount, currency, target_date, status, created_at, updated_at
         ) values ($1,$2::text,$2::text::uuid,$3,$4,$5,$6,$7,$8,$9,$10)
         returning id`,
        [
          row.goalId,
          row.userId,
          row.name,
          row.targetAmount,
          row.currentAmount,
          row.currency,
          row.targetDate,
          row.status,
          row.createdAt,
          row.updatedAt,
        ],
      );
      const id = inserted[0]?.id;
      if (!id) throw new DatabaseError("The ledger did not confirm the savings goal.");
      return { ...row, rowNumber: Number(id) };
    },

    async updateSavingsGoal(userId, goalId, patch) {
      const current = await query<{
        id: string;
        goal_id: string;
        user_id: string;
        name: string;
        target_amount: string;
        current_amount: string;
        currency: string;
        target_date: string;
        status: SavingsGoalRecord["status"];
        created_at: Date;
        updated_at: Date;
      }>(
        settings,
        `select id, goal_id, coalesce(owner_id::text, user_id) as user_id, name, target_amount::text, current_amount::text, currency, target_date,
                status, created_at, updated_at
         from public.savings_goals where goal_id = $1`,
        [goalId],
      );
      const row = current[0];
      if (!row || row.user_id !== userId) throw new AuthError();
      const next: SavingsGoalRecord = {
        ...goalFrom(row),
        name: patch.name ?? row.name,
        targetAmount: patch.targetAmount ? money(patch.targetAmount, true) : money(row.target_amount, true),
        currentAmount: patch.currentAmount ? money(patch.currentAmount, true) : money(row.current_amount, true),
        targetDate: patch.targetDate ?? row.target_date,
        status: patch.status ?? row.status,
        updatedAt: new Date().toISOString(),
      };
      await query(
        settings,
        `update public.savings_goals
         set name = $3, target_amount = $4, current_amount = $5, target_date = $6, status = $7, updated_at = $8
         where goal_id = $1 and owner_id = $2::uuid`,
        [goalId, userId, next.name, next.targetAmount, next.currentAmount, next.targetDate, next.status, next.updatedAt],
      );
      return next;
    },

    async listPendingActions(userId) {
      const rows = await query<PendingRow>(
        settings,
        `select id, action_id, coalesce(owner_id::text, user_id) as user_id, chat_id, action_type, payload_json, status, expires_at, created_at
         from public.pending_actions where owner_id = $1::uuid order by id`,
        [userId],
      );
      return rows.map(pendingFrom);
    },

    async getPendingAction(actionId, ownerId) {
      const rows = await query<PendingRow>(
        settings,
        `select id, action_id, coalesce(owner_id::text, user_id) as user_id, chat_id, action_type, payload_json, status, expires_at, created_at
         from public.pending_actions
         where action_id = $1 and ($2::text is null or coalesce(owner_id::text, user_id) = $2::text)`,
        [actionId, ownerId ?? null],
      );
      return rows[0] ? pendingFrom(rows[0]) : null;
    },

    async appendPendingAction(row) {
      const inserted = await query<{ id: string }>(
        settings,
        `insert into public.pending_actions (
           action_id, user_id, owner_id, chat_id, action_type, payload_json, status, expires_at, created_at
         ) values ($1,$2::text,$2::text::uuid,$3,$4,$5,$6,$7,$8)
         returning id`,
        [row.actionId, row.userId, row.chatId, row.actionType, row.payloadJson, row.status, row.expiresAt, row.createdAt],
      );
      const id = inserted[0]?.id;
      if (!id) throw new DatabaseError("The ledger did not confirm the pending action.");
      return { ...row, rowNumber: Number(id) };
    },

    async updatePendingAction(actionId, patch, ownerId) {
      const current = await query<PendingRow>(
        settings,
        `select id, action_id, coalesce(owner_id::text, user_id) as user_id, chat_id, action_type, payload_json, status, expires_at, created_at
         from public.pending_actions
         where action_id = $1 and ($2::text is null or coalesce(owner_id::text, user_id) = $2::text)`,
        [actionId, ownerId ?? null],
      );
      const row = current[0];
      if (!row) throw new SheetsError("missing_row", "Pending action was not found.");
      const next = pendingFrom(row);
      next.status = patch.status ?? next.status;
      next.payloadJson = patch.payloadJson ?? next.payloadJson;
      await query(
        settings,
        "update public.pending_actions set status = $2, payload_json = $3 where id = $1",
        [row.id, next.status, next.payloadJson],
      );
      return next;
    },
  };
}

function applyTransactionPatch(
  current: TransactionRecord,
  patch: Partial<TransactionChanges> & { status?: TransactionRecord["status"] },
): TransactionRecord {
  return {
    ...current,
    amount: patch.amount ?? current.amount,
    category: patch.category ?? current.category,
    description: patch.description ?? current.description,
    transactionDate: patch.date ?? current.transactionDate,
    type: patch.transactionType ?? current.type,
    paymentMethod: patch.paymentMethod ?? current.paymentMethod,
    status: patch.status ?? current.status,
    updatedAt: new Date().toISOString(),
  };
}

type PendingRow = {
  id: string;
  action_id: string;
  user_id: string;
  chat_id: string;
  action_type: string;
  payload_json: string;
  status: PendingStatus;
  expires_at: Date;
  created_at: Date;
};

function pendingFrom(row: PendingRow): PendingActionRecord {
  return {
    actionId: row.action_id,
    userId: row.user_id,
    chatId: row.chat_id,
    actionType: row.action_type,
    payloadJson: row.payload_json,
    status: row.status,
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
    rowNumber: Number(row.id),
  };
}

function goalFrom(row: {
  id: string;
  goal_id: string;
  user_id: string;
  name: string;
  target_amount: string;
  current_amount: string;
  currency: string;
  target_date: string;
  status: SavingsGoalRecord["status"];
  created_at: Date;
  updated_at: Date;
}): SavingsGoalRecord {
  return {
    goalId: row.goal_id,
    userId: row.user_id,
    name: row.name,
    targetAmount: money(row.target_amount, true),
    currentAmount: money(row.current_amount, true),
    currency: row.currency.trim(),
    targetDate: row.target_date,
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    rowNumber: Number(row.id),
  };
}
