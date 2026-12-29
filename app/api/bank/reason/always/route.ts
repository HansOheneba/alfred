import { z } from "zod";

import { setAlways } from "@/lib/bank/card-actions";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, z.object({ bankMessageId: z.string().uuid(), on: z.boolean() }));
  if (body instanceof Response) return body;
  try {
    return await setAlways(owner.settings.supabase, owner.profile, body.bankMessageId, body.on)
      ? Response.json({ ok: true })
      : fail("Alfred can't remember a category for that payment.", 409);
  } catch (error) {
    logError("bank_reason_always", error);
    return fail("That couldn't be saved.", 500);
  }
}
