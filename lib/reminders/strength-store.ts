import type { SupabaseSettings } from "@/lib/config";
import { REMINDER_STRENGTHS, type ReminderStrength } from "@/lib/onboarding/answers";
import { query } from "@/lib/supabase/connection";

export const isReminderStrength = (value: unknown): value is ReminderStrength =>
  typeof value === "string" && (REMINDER_STRENGTHS as readonly string[]).includes(value);

/** How hard check-ins push. Gentle when nothing is saved yet. */
export async function loadReminderStrength(settings: SupabaseSettings, ownerId: string): Promise<ReminderStrength> {
  const rows = await query<{ reminder_strength: string }>(
    settings,
    "select reminder_strength from public.reminder_preferences where owner_id = $1",
    [ownerId],
  );
  const value = rows[0]?.reminder_strength;
  return isReminderStrength(value) ? value : "gentle";
}

export async function saveReminderStrength(settings: SupabaseSettings, ownerId: string, strength: ReminderStrength): Promise<boolean> {
  const rows = await query<{ owner_id: string }>(
    settings,
    "update public.reminder_preferences set reminder_strength = $2, updated_at = now() where owner_id = $1 returning owner_id",
    [ownerId, strength],
  );
  return rows.length > 0;
}
