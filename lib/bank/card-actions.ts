import type { SupabaseSettings, UserProfile } from "@/lib/config";
import { isUncategorized } from "@/lib/finance/categories";
import { logError } from "@/lib/log";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { query, withBankIngestTransaction } from "@/lib/supabase/connection";
import { learnable, looksLikeOwner, titleCase, VAGUE } from "./ingest";
import { redrawNotices } from "./notices";
import { payeeKey } from "./parse";
import { createSupabaseBankStore, type PayeeRule } from "./store";

export type CardActions = { always?: { payee: string; on: boolean }; restorable?: true };
type Owner = Pick<UserProfile, "profileId" | "preferredName">;
type Row = { id: string; direction: "in" | "out"; kind: string; status: string; counterparty: string; category: string | null; type: string | null; amount: string | null; entry: string | null };

const files = (rule: Pick<PayeeRule, "category" | "kind"> | null | undefined, category: string) => rule?.category === category && !["transfer", "chip_in"].includes(rule.kind ?? "category");

async function rowsFor(settings: SupabaseSettings, ownerId: string, bankIds: string[]): Promise<Row[]> {
  return query<Row>(settings, `select b.id::text,b.direction,b.kind,b.status,b.counterparty,t.category,t.type,t.amount::text,t.status as entry
    from public.bank_messages b left join public.transactions t on t.owner_id=b.owner_id and t.transaction_id=b.transaction_id
    where b.owner_id=$1::uuid and b.id=any($2::uuid[])`, [ownerId, bankIds]);
}

function learnableCategory(row: Row, owner: Owner): string | null {
  if (row.status !== "recorded" || row.kind !== "payment" || row.entry !== "active" || !row.category || Number(row.amount) <= 0) return null;
  if (row.type !== (row.direction === "out" ? "expense" : "income") || isUncategorized(row.category) || VAGUE.has(row.category)) return null;
  return learnable(row.counterparty) && !looksLikeOwner(row.counterparty, owner.preferredName) ? row.category : null;
}

export async function cardActions(settings: SupabaseSettings, owner: Owner, bankIds: string[]): Promise<Map<string, CardActions>> {
  if (!bankIds.length) return new Map();
  const rows = await rowsFor(settings, owner.profileId, bankIds);
  const keys = rows.filter((row) => learnableCategory(row, owner)).map((row) => payeeKey(row.counterparty));
  const rules = keys.length
    ? await query<{ payee_key: string; category: string; kind: PayeeRule["kind"] }>(settings, "select payee_key,category,kind from public.payee_rules where owner_id=$1::uuid and payee_key=any($2::text[])", [owner.profileId, keys])
    : [];
  return new Map(rows.map((row) => {
    const category = learnableCategory(row, owner), rule = rules.find((item) => item.payee_key === payeeKey(row.counterparty));
    return [row.id, {
      ...(category ? { always: { payee: titleCase(row.counterparty), on: files(rule, category) } } : {}),
      ...(row.entry === "deleted" ? { restorable: true as const } : {}),
    }];
  }));
}

export async function setAlways(settings: SupabaseSettings, owner: Owner, bankMessageId: string, on: boolean): Promise<boolean> {
  return withBankIngestTransaction(settings, owner.profileId, async () => {
    const [row] = await rowsFor(settings, owner.profileId, [bankMessageId]);
    const category = row && learnableCategory(row, owner);
    if (!category) return false;
    const bank = createSupabaseBankStore(settings), key = payeeKey(row.counterparty);
    const already = files(await bank.getRule(owner.profileId, key), category);
    if (on && !already) await bank.saveRule(owner.profileId, { payeeKey: key, category, description: "" });
    if (!on && already) await bank.deleteRule(owner.profileId, key);
    return true;
  });
}

export async function putBack(settings: SupabaseSettings, ownerId: string, bankMessageId: string): Promise<boolean> {
  const found = await withBankIngestTransaction(settings, ownerId, async () => {
    const [row] = await query<{ transaction_id: string; status: string }>(settings, `select t.transaction_id::text,t.status from public.bank_messages b
      join public.transactions t on t.owner_id=b.owner_id and t.transaction_id=b.transaction_id where b.owner_id=$1::uuid and b.id=$2::uuid`, [ownerId, bankMessageId]);
    if (row?.status === "deleted") await createSupabaseFinanceStore(settings).updateTransaction(ownerId, row.transaction_id, { status: "active" });
    return row?.status;
  });
  if (found === "deleted") await redrawNotices(settings, ownerId, [bankMessageId]).catch((error) => logError("bank_notice_redraw", error));
  return found !== undefined;
}
