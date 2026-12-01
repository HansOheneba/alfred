import { z } from "zod";

import { saveBudgetFor } from "@/lib/finance/budget-save";
import { newTransactionId } from "@/lib/finance/ids";
import { yearMonthSchema } from "@/lib/finance/schemas";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const saveBody = z.object({
  category: z.string().trim().min(1).max(40),
  amount: z.string(),
  period: yearMonthSchema,
});

const deleteBody = z.object({ budgetId: z.string().min(8).max(80) });

export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, saveBody);
  if (body instanceof Response) return body;

  try {
    // The same save chat makes, with the same checks.
    const saved = await saveBudgetFor(owner.store, owner.profile, body, new Date(), newTransactionId);
    if (!saved.ok) return fail(saved.message, 400);
    return Response.json({ ok: true, budget: saved.budget, previous: saved.previous });
  } catch (error) {
    logError("budget_save", error);
    return fail("That budget could not be saved.", 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, deleteBody);
  if (body instanceof Response) return body;

  try {
    const removed = await owner.store.deleteBudget(owner.profile.profileId, body.budgetId);
    if (!removed) return fail("That budget isn't available.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    logError("budget_delete", error);
    return fail("That budget could not be removed.", 500);
  }
}
