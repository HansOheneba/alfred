import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export type DeletedData = { removed: Record<string, number> };

/**
 * Removes everything someone has logged or said to Alfred: payments, budgets,
 * investments, chats and what Alfred learned from them. Their account,
 * settings and connections stay, so they start fresh without signing up again.
 */
export async function deleteOwnerData(settings: SupabaseSettings, ownerId: string): Promise<DeletedData> {
  const rows = await query<{ result: { status: string; removed?: Record<string, number> } }>(
    settings,
    "select public.alfred_delete_owner_data($1::uuid) as result",
    [ownerId],
  );
  const result = rows[0]?.result;
  if (result?.status !== "deleted") throw new Error("Your profile could not be found.");
  return { removed: result.removed ?? {} };
}
