import { z } from "zod";

import { ANNOUNCEMENT_IDS } from "@/lib/announcements/catalog";
import { answerAnnouncement } from "@/lib/announcements/store";
import { logError } from "@/lib/log";
import { privateJSON, sameOrigin } from "@/lib/notifications/http";
import { readBody, requireOwner } from "@/lib/web/api";

const answerBody = z.object({ id: z.enum(ANNOUNCEMENT_IDS), answer: z.enum(["set_up", "not_now"]) });

/** Set it up or Not now, from the pop-up or from Chat. Recorded only: Alfred isn't asked anything. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, answerBody);
  if (body instanceof Response) return body;
  try {
    await answerAnnouncement(owner.settings.supabase, owner.profile.profileId, body.id, body.answer, new Date());
    return privateJSON({ ok: true });
  } catch (error) {
    logError("announcement_answer", error);
    return privateJSON({ ok: false, text: "That couldn’t be saved. Try again." }, 500);
  }
}
