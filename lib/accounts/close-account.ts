import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export type ScreenshotRemover = (paths: string[]) => Promise<void>;

/**
 * Closes someone's account for good. Their feedback screenshots go from
 * Storage first: if that fails, nothing else has changed and they can try
 * again. Then the database removes their sign-in and everything that hangs
 * off it, in one go.
 */
export async function closeAccount(settings: SupabaseSettings, ownerId: string, removeScreenshots: ScreenshotRemover | null): Promise<void> {
  const rows = await query<{ screenshots: string[] | null }>(settings, "select screenshots from public.feedback where owner_id = $1", [ownerId]);
  const paths = rows.flatMap((row) => row.screenshots ?? []).filter((path) => path.startsWith(`${ownerId}/`));
  if (paths.length) {
    if (!removeScreenshots) throw new Error("Feedback screenshots can't be removed here.");
    await removeScreenshots(paths);
  }
  const [result] = await query<{ result: { status: string } }>(settings, "select public.alfred_close_account($1::uuid) as result", [ownerId]);
  if (result?.result?.status !== "closed") throw new Error("Your profile could not be found.");
}
