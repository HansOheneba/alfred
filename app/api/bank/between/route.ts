import { z } from "zod";

import { applyLabel, loggedAutomatically } from "@/lib/bank/ingest";
import { redrawNotices } from "@/lib/bank/notices";
import { createSupabaseBankStore, type BankMessage } from "@/lib/bank/store";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import type { SupabaseSettings } from "@/lib/config";
import { newTransactionId } from "@/lib/finance/ids";
import { logError } from "@/lib/log";
import { query, withBankIngestTransaction } from "@/lib/supabase/connection";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const entryId = z.string().uuid();

/** The text an Activity entry was logged from, when it can still be marked Between my accounts. */
async function movableText(settings: SupabaseSettings, ownerId: string, transactionId: string): Promise<string | null> {
  const rows = await query<{ id: string; channel: BankMessage["channel"]; kind: BankMessage["kind"]; status: BankMessage["status"]; transaction_id: string }>(settings,
    "select id::text, channel, kind, status, transaction_id::text from public.bank_messages where owner_id=$1::uuid and transaction_id::text=$2 limit 1",
    [ownerId, transactionId]);
  const row = rows[0];
  return row && loggedAutomatically({ channel: row.channel, kind: row.kind, status: row.status, transactionId: row.transaction_id }) ? row.id : null;
}

/** Whether an Activity entry came from a text that can be marked Between my accounts. */
export async function GET(request: Request): Promise<Response> {
  if (!bankTextsOn()) return Response.json({ ok: true, movable: false });
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const id = entryId.safeParse(new URL(request.url).searchParams.get("transactionId"));
  if (!id.success) return fail("That payment isn't one Alfred knows.", 400);
  try {
    return Response.json({ ok: true, movable: Boolean(await movableText(owner.settings.supabase, owner.profile.profileId, id.data)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("bank_between_read", error);
    return Response.json({ ok: true, movable: false });
  }
}

/** Marks an entry logged from a text as money moved between the person's own accounts. Applies once; the payee isn't remembered. */
export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, z.object({ transactionId: entryId }));
  if (body instanceof Response) return body;
  try {
    const settings = owner.settings.supabase, ownerId = owner.profile.profileId;
    // Under the same lock as arriving texts, so a text pairing at that moment can't race the move.
    const moved = await withBankIngestTransaction(settings, ownerId, async () => {
      const messageId = await movableText(settings, ownerId, body.transactionId);
      if (!messageId) return null;
      const result = await applyLabel({ bank: createSupabaseBankStore(settings), ledger: owner.store, now: new Date(), createId: newTransactionId }, owner.profile, messageId, { kind: "transfer" }, { learn: false });
      return { messageId, result };
    });
    if (!moved) return fail("Only a payment logged from a text can be moved between your accounts.", 409);
    if (!moved.result.ok) return fail(moved.result.text, 409);
    const { messageId, result } = moved;
    // The Chat card for this text shows it moved too.
    await redrawNotices(settings, ownerId, [messageId]).catch((error) => logError("bank_notice_redraw", error));
    return Response.json({ ok: true, text: result.text });
  } catch (error) {
    logError("bank_between", error);
    return fail("That payment couldn't be moved.", 500);
  }
}
