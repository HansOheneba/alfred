import { z } from "zod";

import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { privateJSON, sameOrigin } from "@/lib/notifications/http";
import { moveSetup, SETUP_IN_CHAT_COOKIE, SETUP_MOVES } from "@/lib/onboarding/chat-setup";
import { readBody, requireOwner } from "@/lib/web/api";

const stepBody = z.object({ step: z.enum(SETUP_MOVES) });

/** Half an hour to link from Chat and come back. */
const LINKING_SECONDS = 30 * 60;

/**
 * A button on one of the walkthrough's cards in Chat: saves the tap as their message and Alfred's next
 * card. Alfred isn't asked anything. Tapping twice changes nothing; a tap on an older card is out of step.
 */
export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, stepBody);
  if (body instanceof Response) return body;
  try {
    const moved = await moveSetup(createSupabaseMessageLog(owner.settings.supabase), owner.profile.profileId, body.step);
    if (moved === "out_of_step") return privateJSON({ ok: false, text: "That step has moved on." }, 409);
    const response = privateJSON({ ok: true });
    // Waiting at Link, the setup screen the shortcut opens sends them back here; once linked it no longer does.
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    if (body.step === "link") response.headers.append("set-cookie", `${SETUP_IN_CHAT_COOKIE}=chat; Path=/; Max-Age=${LINKING_SECONDS}; HttpOnly; SameSite=Lax${secure}`);
    if (body.step === "automation") response.headers.append("set-cookie", `${SETUP_IN_CHAT_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`);
    return response;
  } catch (error) {
    logError("texts_setup_chat_step", error);
    return privateJSON({ ok: false, text: "That couldn’t be saved. Try again." }, 500);
  }
}
