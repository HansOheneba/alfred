import type { SupabaseSettings } from "@/lib/config";
import { isOwnScreenshot } from "@/lib/feedback/storage";
import { query } from "@/lib/supabase/connection";

export type ScreenshotRemover = (paths: string[]) => Promise<void>;

export async function closeAccount(settings: SupabaseSettings, ownerId: string, removeScreenshots: ScreenshotRemover | null): Promise<void> {
  const rows = await query<{ screenshots: string[] | null }>(settings, "select screenshots from public.feedback where owner_id = $1", [ownerId]);
  const paths = rows.flatMap((row) => row.screenshots ?? []).filter((path) => isOwnScreenshot(ownerId, path));
  if (paths.length) {
    if (!removeScreenshots) throw new Error("Feedback screenshots can't be removed here.");
    await removeScreenshots(paths);
  }
  const [result] = await query<{ result: { status: string } }>(settings, "select public.alfred_close_account($1::uuid) as result", [ownerId]);
  if (result?.result?.status !== "closed") throw new Error("Your profile could not be found.");
}
