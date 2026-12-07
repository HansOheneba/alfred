import { z } from "zod";

import { latestTestReceipts, setTestMode, testModeOn } from "@/lib/bank/sms-test-mode";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const headers = { "Cache-Control": "no-store" };
const switchBody = z.object({ on: z.boolean() }).strict();

/** Whether test mode is on, and the latest texts it received ("Test received"). */
export async function GET(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const [testMode, receipts] = await Promise.all([
      testModeOn(owner.settings.supabase, owner.profile.profileId),
      latestTestReceipts(owner.settings.supabase, owner.profile.profileId),
    ]);
    return Response.json({ ok: true, testMode, receipts }, { headers });
  } catch (error) {
    logError("sms_test_receipts", error);
    return fail("Test texts could not be loaded.", 500);
  }
}

/** Turns test mode on or off for the person's forwarding key. */
export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, switchBody);
  if (body instanceof Response) return body;
  try {
    if (!(await setTestMode(owner.settings.supabase, owner.profile.profileId, body.on))) return fail("Create a forwarding key first.", 409);
    return Response.json({ ok: true, testMode: body.on }, { headers });
  } catch (error) {
    logError("sms_test_mode", error);
    return fail("Test mode could not be changed.", 500);
  }
}
