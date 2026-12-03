
import { after } from "next/server";

import { readResendConfig } from "@/lib/email/resend";

import { getDatabaseSettings } from "@/lib/env";
import { readFeedbackRecipients } from "@/lib/feedback/email";
import { logError } from "@/lib/log";
import { callerBucket } from "@/lib/security/caller";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { query } from "@/lib/supabase/connection";
import { emailWaitlistJoin, WAITING_LIST, type WaitingRow } from "@/lib/waitlist/email";
import { emailOnTheList } from "@/lib/waitlist/on-the-list";
import { INSERT_WAITLIST_EMAIL, joinWaitlist, normaliseWaitlistEmail, WAITLIST_EMAIL_ERROR } from "@/lib/waitlist/join";

const WINDOW_MS = 15 * 60 * 1000;
const TRIES_PER_WINDOW = 10;

const TRY_AGAIN = "That didn’t go through. Try again in a minute.";

/**
 * Daily ceilings on the emails a join sends, across everyone. Someone using many
 * addresses can't make Alfred email thousands of strangers or flood the team.
 * Past a ceiling the person still joins; each team alert lists everyone waiting,
 * so the next one catches up.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const CONFIRMATIONS_PER_DAY = 100;
const TEAM_ALERTS_PER_DAY = 25;

async function underDailyCap(settings: ReturnType<typeof getDatabaseSettings>, bucket: string, limit: number): Promise<boolean> {
  try {
    return await new DbRateLimiter(settings, limit, DAY_MS).allow(bucket, Date.now());
  } catch (error) {
    logError("waitlist_email_cap", error);
    return false;
  }
}

/** Where a plain form post lands: the joined page, or the same page with what went wrong. */
export type JoinProblem = "email" | "busy" | "failed";

/**
 * The form sends JSON once the page's code is running. Before that, or in a browser that
 * can't run it, the form posts itself; then the answer is a page instead of JSON.
 */
export async function POST(request: Request): Promise<Response> {
  const fromForm = !(request.headers.get("content-type") ?? "").includes("application/json");
  const answer = (problem: JoinProblem | null, text: string, status: number) => fromForm
    ? Response.redirect(new URL(problem ? `/joined/${problem}` : "/joined", request.url), 303)
    : Response.json(problem ? { ok: false, text } : { ok: true }, { status });
  let raw: unknown;
  try {
    raw = fromForm ? (await request.formData()).get("email") : ((await request.json()) as { email?: unknown } | null)?.email;
  } catch {
    return answer("email", WAITLIST_EMAIL_ERROR, 400);
  }
  const email = normaliseWaitlistEmail(raw);
  if (!email) return answer("email", WAITLIST_EMAIL_ERROR, 400);

  try {
    const settings = getDatabaseSettings();
    const allowed = await new DbRateLimiter(settings, TRIES_PER_WINDOW, WINDOW_MS).allow(callerBucket(request, "waitlist"), Date.now());
    if (!allowed) {
      return answer("busy", "Too many tries. Wait a few minutes, then try again.", 429);
    }
    const result = await joinWaitlist(email, async (value) => {
      const rows = await query<{ invite_token: string }>(settings, INSERT_WAITLIST_EMAIL, [value]);
      return rows[0]?.invite_token ?? null;
    });
    const resend = readResendConfig();
    // The person gets an email saying they're on the list, after the page already says so.
    if (result.status === "joined" && resend) {
      after(async () => {
        if (!(await underDailyCap(settings, "waitlist-confirmations", CONFIRMATIONS_PER_DAY))) return;
        const sent = await emailOnTheList(resend, email)
          .catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }));
        if (!sent.ok) logError("waitlist_confirmation_email", new Error(sent.message));
      });
    }
    // The team hears about each new person by email too.
    const to = readFeedbackRecipients();
    if (result.status === "joined" && resend && to.length) {
      const token = result.token;
      const joinedAt = new Date();
      after(async () => {
        if (!(await underDailyCap(settings, "waitlist-team-alerts", TEAM_ALERTS_PER_DAY))) return;
        const waiting = await query<WaitingRow>(settings, WAITING_LIST, []).catch(() => null);
        const sent = await emailWaitlistJoin(resend, to, { email, token, joinedAt }, waiting)
          .catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }));
        if (!sent.ok) logError("waitlist_email", new Error(sent.message));
      });
    }
    // The same answer whether the email is new or already waiting, so nobody can check who is on the list.
    return answer(null, "", 200);
  } catch (error) {
    logError("waitlist_join", error);
    return answer("failed", TRY_AGAIN, 500);
  }
}
