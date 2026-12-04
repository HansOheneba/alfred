import { z } from "zod";

import { ANNOUNCEMENT_IDS } from "@/lib/announcements/catalog";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { answerAnnouncement, answerNotNow } from "@/lib/announcements/store";
import { logError } from "@/lib/log";
import { privateJSON, sameOrigin } from "@/lib/notifications/http";
import { readBody, requireOwner } from "@/lib/web/api";

const answerBody = z.object({ id: z.enum(ANNOUNCEMENT_IDS), answer: z.enum(["set_up", "not_now"]) });

/** Set it up or Not now, from the pop-up or from Chat. Alfred isn't asked anything; Not now gets a fixed reply in Chat. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, answerBody);
  if (body instanceof Response) return body;
  try {
    const settings = owner.settings.supabase;
    const ownerId = owner.profile.profileId;
    if (body.answer === "not_now") await answerNotNow({ settings, log: createSupabaseMessageLog(settings), ownerId, id: body.id, now: new Date() });
    else await answerAnnouncement(settings, ownerId, body.id, body.answer, new Date());
    return privateJSON({ ok: true });
  } catch (error) {
    logError("announcement_answer", error);
    return privateJSON({ ok: false, text: "That couldn’t be saved. Try again." }, 500);
  }
}
