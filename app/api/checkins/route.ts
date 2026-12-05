import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { zonedYmd } from "@/lib/finance/dates";
import { readReportingTransactions } from "@/lib/finance/store";
import { checkinsLaterToday, nothingToLog, pendingCheckin, skipRestOfToday } from "@/lib/reminders/checkin-delivery";
import { nothingReply, postFewerCheckins, postFreshStart, postKeepAnswer, postNothingToLog } from "@/lib/reminders/checkin-chat";
import { fewerCheckins, freshStart } from "@/lib/reminders/comeback";
import { loadCheckinPlan, resumeCheckins, saveCheckinPlan } from "@/lib/reminders/comeback-store";
import { checkInToday } from "@/lib/milestones/store";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

/** The check-in they haven't answered yet today, if any. The app shows it when it opens. */
export async function GET(): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false }, 401);
  try {
    return privateJSON({ ok: true, pending: await pendingCheckin(getStudioSettings().supabase, user.id, new Date()) });
  } catch (error) {
    logError("checkin_pending", error);
    return privateJSON({ ok: false }, 500);
  }
}

type Answer = { answer: "nothing"; chat?: boolean } | { answer: "keep" | "skip" | "fewer" | "resume" | "fresh" };

function readAnswer(body: unknown): Answer | null {
  if (!body || typeof body !== "object") return null;
  const { answer, chat } = body as { answer?: unknown; chat?: unknown };
  if (answer === "nothing") return { answer, chat: chat === true };
  if (answer === "keep" || answer === "skip" || answer === "fewer" || answer === "resume" || answer === "fresh") return { answer };
  return null;
}

/**
 * - "nothing": "Nothing to log", from the app or straight from the notification. Answers the latest
 *   check-in only. From the full-screen check-in it also goes into the chat, with Alfred's reply.
 * - "keep" / "skip": their answer when Alfred asks whether today's later check-ins should still come.
 * - "fewer": "Fewer check-ins" on the day-6 notification. Alfred says in chat what changed.
 * - "resume": "Keep checking in" on the day-14 note. The ladder starts over.
 * - "fresh": "Yes, start Monday" under the Sunday letter: one check-in, in the evening.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false, text: "Sign in to answer Alfred." }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let body: unknown;
  try { body = await notificationJSON(request); } catch { return privateJSON({ ok: false }, 400); }
  const answer = readAnswer(body);
  if (!answer) return privateJSON({ ok: false }, 400);
  const settings = getStudioSettings();
  const now = new Date();
  try {
    if (answer.answer === "nothing") {
      const answered = await nothingToLog(settings.supabase, user.id, now);
      const profile = await createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id);
      if (profile) {
        // From the full-screen check-in, Alfred's reply goes into the chat, with the Milestones card under it.
        const log = answer.chat ? createSupabaseMessageLog(settings.supabase) : undefined;
        if (log) {
          const transactions = await readReportingTransactions(createSupabaseFinanceStore(settings.supabase), user.id);
          const reply = nothingReply({ transactions, userId: user.id, currency: profile.currency, today: zonedYmd(now, profile.timezone) });
          await postNothingToLog(log, user.id, answered, reply);
        }
        await checkInToday(settings.supabase, { ownerId: user.id, timezone: profile.timezone, now, source: "nothing", log });
      }
      return privateJSON({ ok: true });
    }
    if (answer.answer === "resume") {
      await resumeCheckins(settings.supabase, user.id, now);
      return privateJSON({ ok: true });
    }
    if (answer.answer === "fewer" || answer.answer === "fresh") {
      const [plan, profile] = await Promise.all([loadCheckinPlan(settings.supabase, user.id), createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id)]);
      if (!plan || !profile) return privateJSON({ ok: false }, 409);
      const today = zonedYmd(now, profile.timezone);
      const log = createSupabaseMessageLog(settings.supabase);
      if (answer.answer === "fresh") {
        await saveCheckinPlan(settings.supabase, user.id, freshStart(plan));
        // It starts tomorrow: nothing more tonight.
        await skipRestOfToday(settings.supabase, user.id, now);
        await postFreshStart(log, user.id, today);
      } else {
        const fewer = fewerCheckins(plan);
        await saveCheckinPlan(settings.supabase, user.id, fewer.plan);
        await postFewerCheckins(log, user.id, today, fewer.text);
      }
      return privateJSON({ ok: true });
    }
    const keep = answer.answer === "keep";
    const { date, later } = keep ? await checkinsLaterToday(settings.supabase, user.id, now) : await skipRestOfToday(settings.supabase, user.id, now);
    await postKeepAnswer(createSupabaseMessageLog(settings.supabase), user.id, date, keep, later);
    return privateJSON({ ok: true });
  } catch (error) {
    logError("checkin_quiet", error);
    return privateJSON({ ok: false, text: "Alfred couldn't save that. Try again." }, 500);
  }
}
