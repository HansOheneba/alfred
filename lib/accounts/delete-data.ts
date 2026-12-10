import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export type DeletedData = { removed: Record<string, number> };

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
