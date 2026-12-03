import { createClient } from "@supabase/supabase-js";

import { FEEDBACK_BUCKET } from "@/lib/feedback/send";

export type FeedbackBucket = ReturnType<ReturnType<typeof createClient>["storage"]["from"]>;

export function isOwnScreenshot(ownerId: string, path: string): boolean {
  return path.startsWith(`${ownerId}/`);
}

/** A project's private screenshot bucket, through its service role. */
export function bucketAt(url: string, serviceRole: string): FeedbackBucket {
  return createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from(FEEDBACK_BUCKET);
}

/** This deployment's screenshot bucket. Null when the keys aren't set. */
export function feedbackBucket(): FeedbackBucket | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && serviceRole ? bucketAt(url, serviceRole) : null;
}
