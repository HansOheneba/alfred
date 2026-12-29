import { z } from "zod";

import { putBack } from "@/lib/bank/card-actions";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, z.object({ bankMessageId: z.string().uuid() }));
  if (body instanceof Response) return body;
  try {
    return await putBack(owner.settings.supabase, owner.profile.profileId, body.bankMessageId)
      ? Response.json({ ok: true })
      : fail("That payment can't be put back.", 409);
  } catch (error) {
    logError("bank_reason_restore", error);
    return fail("That payment couldn't be put back.", 500);
  }
}
