import { z } from "zod";

import { saveConfirmedNow } from "@/lib/finance/action-router";
import { readCategories } from "@/lib/finance/categories";
import { zonedYmd } from "@/lib/finance/dates";
import { newTransactionId } from "@/lib/finance/ids";
import { rememberedCategory } from "@/lib/finance/merchants";
import { searchPayment, searchPaymentAction } from "@/lib/finance/search-payment";
import { logError } from "@/lib/log";
import { fail, type Owner } from "@/lib/web/api";

export const searchLogBody = z.union([
  z.object({ text: z.string().trim().min(1).max(60), preview: z.literal(true) }),
  /** Made once per tap, so a retried request saves the payment once. */
  z.object({ text: z.string().trim().min(1).max(60), requestId: z.string().uuid() }),
]);

export async function handleSearchLog(owner: Pick<Owner, "profile" | "store">, input: z.infer<typeof searchLogBody>, now = new Date(), createId: () => string = newTransactionId): Promise<Response> {
  try {
    const userId = owner.profile.profileId;
    const [custom, rows, pending] = await Promise.all([readCategories(owner.store, userId), owner.store.listTransactions(userId), owner.store.listPendingActions(userId)]);
    const payment = searchPayment(input.text, owner.profile.currency, custom, (word) => rememberedCategory(word, rows, pending));
    if ("preview" in input) return Response.json({ ok: true, payment });
    const action = payment ? searchPaymentAction(payment, zonedYmd(now, owner.profile.timezone)) : null;
    if (!payment || !action) return fail("That doesn't read as a payment. Add an amount and what it was for.", 400);
    const saved = await saveConfirmedNow(action, { store: owner.store, profile: owner.profile, now, createId }, `web-search:${userId}:${input.requestId}`);
    if (!saved.ok) return fail(saved.message, 400);
    const row = saved.saved[0];
    return Response.json({ ok: true, payment: { transactionId: row.transactionId, type: row.type, item: row.description, amount: row.amount, currency: row.currency, category: row.category } });
  } catch (error) {
    logError("search_log", error);
    return fail("That payment could not be saved.", 500);
  }
}
