import { z } from "zod";

import { changeTextReason, NO_TEXT, readTextStory, type TextRef } from "@/lib/bank/service";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const id = z.string().uuid();
const ref = z.union([z.object({ bankMessageId: id }), z.object({ transactionId: id })]);

export async function GET(request: Request): Promise<Response> {
  if (!bankTextsOn()) return Response.json({ ok: true, ...NO_TEXT });
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const params = new URL(request.url).searchParams;
  const asked = ref.safeParse(params.has("bankMessageId") ? { bankMessageId: params.get("bankMessageId") } : { transactionId: params.get("transactionId") });
  if (!asked.success) return fail("That payment isn't one Alfred knows.", 400);
  try {
    const story = await readTextStory(owner.settings.supabase, owner.profile, asked.data as TextRef);
    return Response.json({ ok: true, ...story }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("bank_reason_read", error);
    return Response.json({ ok: true, ...NO_TEXT });
  }
}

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
