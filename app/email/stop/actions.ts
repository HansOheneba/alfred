"use server";

import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { stopNewsEmails } from "@/lib/email/news";

export type StopResult = "stopped" | "unknown" | "failed";

/** "Stop these emails" from an announcement email. Works without signing in; the token says whose. */
export async function stopEmails(token: string): Promise<StopResult> {
  try {
    return (await stopNewsEmails(getDatabaseSettings(), token)) ? "stopped" : "unknown";
  } catch (error) {
    logError("news_email_stop", error);
    return "failed";
  }
}
