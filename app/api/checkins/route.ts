import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { zonedYmd } from "@/lib/finance/dates";
import { readReportingTransactions } from "@/lib/finance/store";
import { checkinsLaterToday, nothingToLog, pendingCheckin, skipRestOfToday } from "@/lib/reminders/checkin-delivery";
import { nothingReply, postKeepAnswer, postNothingToLog } from "@/lib/reminders/checkin-chat";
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

type Answer = { answer: "nothing"; chat?: boolean } | { answer: "keep" | "skip" };

function readAnswer(body: unknown): Answer | null {
  if (!body || typeof body !== "object") return null;
  const { answer, chat } = body as { answer?: unknown; chat?: unknown };
  if (answer === "nothing") return { answer, chat: chat === true };
  if (answer === "keep" || answer === "skip") return { answer };
  return null;
}

/**
 * - "nothing": "Nothing to log", from the app or straight from the notification. Answers the latest
 *   check-in only. From the full-screen check-in it also goes into the chat, with Alfred's reply.
 * - "keep" / "skip": their answer when Alfred asks whether today's later check-ins should still come.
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
      if (answer.chat) {
        const profile = await createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id);
        if (profile) {
          const transactions = await readReportingTransactions(createSupabaseFinanceStore(settings.supabase), user.id);
          const reply = nothingReply({ transactions, userId: user.id, currency: profile.currency, today: zonedYmd(now, profile.timezone) });
          await postNothingToLog(createSupabaseMessageLog(settings.supabase), user.id, answered, reply);
        }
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
