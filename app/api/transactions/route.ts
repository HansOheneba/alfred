import { z } from "zod";

import { CATEGORY_ICONS, CATEGORY_TONES } from "@/lib/finance/category-style";
import { pickCategory } from "@/lib/finance/pick-category";
import { filesAutomaticPayment, writeTransactions } from "@/lib/finance/transactions";
import { isSaneTransactionDate, zonedYmd } from "@/lib/finance/dates";
import { newTransactionId } from "@/lib/finance/ids";
import { amountSchema, isoDateSchema } from "@/lib/finance/schemas";
import { overCap } from "@/lib/finance/amount-cap";
import { amountProblem, canonicalizeAmount, toMinor } from "@/lib/finance/money";
import { logError } from "@/lib/log";
import { checkInToday } from "@/lib/milestones/store";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const categoryStyle = z.object({ icon: z.enum(CATEGORY_ICONS).optional(), tone: z.enum(CATEGORY_TONES).optional() }).optional();

const editBody = z.object({
  transactionId: z.string().uuid(),
  changes: z
    .object({
      amount: z.string().optional(),
      category: z.string().trim().min(1).max(40).optional(),
      description: z.string().trim().min(1).max(200).optional(),
      date: isoDateSchema.optional(),
      transactionType: z.enum(["income", "expense"]).optional(),
      includedFee: z.string().optional(),
      paymentMethod: z.string().trim().min(1).max(60).optional(),
      categoryStyle,
    })
    .refine((changes) => Object.values(changes).some((value) => value != null), "Change at least one field."),
});

const deleteBody = z.object({ transactionId: z.string().uuid() });

const addBody = z.object({
  requestId: z.string().uuid(),
  transactionType: z.enum(["income", "expense"]),
  amount: z.string(),
  description: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(40),
  categoryStyle,
  date: isoDateSchema.optional(),
  paymentMethod: z.string().trim().max(60).optional(),
});

export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, addBody);
  if (body instanceof Response) return body;

  try {
    const userId = owner.profile.profileId;
    const amount = canonicalizeAmount(body.amount);
    if (!amount || !amountSchema.safeParse(amount).success || overCap(amount, owner.profile.currency)) return fail(amountProblem(body.amount, owner.profile.currency), 400);
    const today = zonedYmd(new Date(), owner.profile.timezone);
    const date = body.date ?? today;
    if (!isSaneTransactionDate(date, today)) return fail("That date isn't one Alfred can store.", 400);
    const now = new Date();
    const category = await pickCategory({ store: owner.store, userId, raw: body.category, type: body.transactionType, style: body.categoryStyle, createId: newTransactionId, now });
    if (!category.ok) return fail(category.message, 400);
    const { succeeded, failed } = await writeTransactions({
      store: owner.store,
      userId,
      drafts: [{
        transactionType: body.transactionType,
        amount,
        currency: owner.profile.currency,
        category: category.name,
        description: body.description,
        date,
        paymentMethod: body.paymentMethod ?? "",
        notes: "",
      }],
      sourcePrefix: `web-add:${userId}:${body.requestId}`,
      createId: newTransactionId,
      now,
    });
    if (!succeeded[0]) {
      if (failed[0]) logError("transaction_add", new Error(failed[0].message));
      return fail("That payment could not be saved.", 500);
    }
    await checkInToday(owner.settings.supabase, { ownerId: userId, timezone: owner.profile.timezone, now, source: "log" });
    return Response.json({ ok: true, transaction: succeeded[0] });
  } catch (error) {
    logError("transaction_add", error);
    return fail("That payment could not be saved.", 500);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, editBody);
  if (body instanceof Response) return body;

  try {
    const userId = owner.profile.profileId;
    const target = (await owner.store.listTransactions(userId)).find(
      (item) => item.transactionId === body.transactionId && item.status === "active",
    );
    if (!target) return fail("That transaction isn't available.", 404);

    const { changes } = body;
    const baseAmount = changes.amount == null ? target.amount : canonicalizeAmount(changes.amount);
    if (!baseAmount || !amountSchema.safeParse(baseAmount).success || (changes.amount != null && overCap(baseAmount, target.currency))) {
      return fail(amountProblem(changes.amount, target.currency), 400);
    }
    const splitFee = changes.includedFee ? canonicalizeAmount(changes.includedFee) : null;
    if (changes.includedFee && (!splitFee || !amountSchema.safeParse(splitFee).success)) {
      return fail("Enter a positive fee amount with up to two decimals.", 400);
    }
    const type = changes.transactionType ?? target.type;
    if (splitFee) {
      if (type !== "expense" || target.category === "Fees") return fail("Only an expense outside Fees can have a fee split out.", 400);
      if (toMinor(splitFee) >= toMinor(baseAmount)) return fail("The included fee must be less than the payment amount.", 400);
    }
    let category: string | undefined;
    if (changes.category || changes.transactionType) {
      const picked = await pickCategory({ store: owner.store, userId, raw: changes.category ?? target.category, type, style: changes.categoryStyle, createId: newTransactionId, now: new Date() });
      if (!picked.ok) return fail(picked.message, 400);
      category = picked.name;
    }
    const today = zonedYmd(new Date(), owner.profile.timezone);
    if (changes.date && !isSaneTransactionDate(changes.date, today)) return fail("That date isn't one Alfred can store.", 400);

    const principalAmount = splitFee ? ((toMinor(baseAmount) - toMinor(splitFee)) / 100).toFixed(2) : changes.amount == null ? undefined : baseAmount;
    const filed = filesAutomaticPayment(target, category ?? target.category);
    const updated = await owner.store.updateTransaction(userId, target.transactionId, {
      amount: principalAmount,
      category,
      description: changes.description,
      date: changes.date,
      transactionType: changes.transactionType,
      paymentMethod: changes.paymentMethod,
    });
    if (splitFee) {
      const now = new Date().toISOString();
      await owner.store.appendTransaction({
        transactionId: newTransactionId(),
        createdAt: now,
        transactionDate: changes.date ?? target.transactionDate,
        userId,
        type: "expense",
        amount: splitFee,
        currency: target.currency,
        category: "Fees",
        description: `Fees · ${(changes.description ?? target.description).slice(0, 180)}`,
        paymentMethod: target.paymentMethod,
        notes: "",
        status: "active",
        updatedAt: now,
        sourceUpdateId: `split-fee:${target.transactionId}:${now}`,
      });
    }
    if (filed) {
      await checkInToday(owner.settings.supabase, { ownerId: userId, timezone: owner.profile.timezone, now: new Date(), source: "log" });
    }
    return Response.json({ ok: true, transaction: updated });
  } catch (error) {
    logError("transaction_edit", error);
    return fail("That change could not be saved.", 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, deleteBody);
  if (body instanceof Response) return body;

  try {
    const userId = owner.profile.profileId;
    const target = (await owner.store.listTransactions(userId)).find(
      (item) => item.transactionId === body.transactionId && item.status === "active",
    );
    if (!target) return fail("That transaction isn't available.", 404);
    await owner.store.updateTransaction(userId, target.transactionId, { status: "deleted" });
    return Response.json({ ok: true });
  } catch (error) {
    logError("transaction_delete", error);
    return fail("That transaction could not be removed.", 500);
  }
}
