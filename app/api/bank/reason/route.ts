import { z } from "zod";

import { changeTextReason, readTextReason, type TextRef } from "@/lib/bank/service";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const id = z.string().uuid();
/** The text itself, from a Chat card, or the entry it was logged as, from Activity. */
const ref = z.union([z.object({ bankMessageId: id }), z.object({ transactionId: id })]);

/** What a payment logged from a text was filed as, for its "What was this?" choices. `reason` is null when it can't be changed here. */
export async function GET(request: Request): Promise<Response> {
  if (!bankTextsOn()) return Response.json({ ok: true, reason: null });
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const params = new URL(request.url).searchParams;
  const asked = ref.safeParse(params.has("bankMessageId") ? { bankMessageId: params.get("bankMessageId") } : { transactionId: params.get("transactionId") });
  if (!asked.success) return fail("That payment isn't one Alfred knows.", 400);
  try {
    const reason = await readTextReason(owner.settings.supabase, owner.profile.profileId, asked.data as TextRef);
    return Response.json({ ok: true, reason }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("bank_reason_read", error);
    return Response.json({ ok: true, reason: null });
  }
}

/** Changes what a payment logged from a text was, once. Choosing what it already is changes nothing. */
export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, z.intersection(ref, z.object({ choice: z.string().trim().min(1).max(40) })));
  if (body instanceof Response) return body;
  try {
    const { choice, ...text } = body;
    const result = await changeTextReason(owner.settings.supabase, owner.profile, text as TextRef, choice);
    return result.ok ? Response.json({ ok: true, text: result.text }) : fail(result.text, 409);
  } catch (error) {
    logError("bank_reason", error);
    return fail("That payment couldn't be changed.", 500);
  }
}
