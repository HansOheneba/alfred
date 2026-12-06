import { z } from "zod";

import { isClientMessageId } from "@/lib/accounts/messages";
import { LIMITS } from "@/lib/config";

const clientId = z.string().refine(isClientMessageId, "Invalid message id.");
const replyToPayment = z.object({ bankMessageId: z.string().uuid(), requiresPurpose: z.boolean() }).strict().nullable().optional();

export const chatTextSchema = z
  .object({
    text: z.string().trim().min(1).max(LIMITS.maxUserTextChars),
    clientId,
    /** The purpose question the person actually saw, even if a newer alert arrived. */
    replyToPayment,
    /** Explicitly detach from a payment reply and begin a separate request. */
    newTopic: z.literal(true).optional(),
    /** Sent by a tap outside chat (a usual spend): always asks with a Confirm card before saving. */
    ask: z.literal(true).optional(),
    /** The "Always for …" switch was on: remember the answer for the payee. */
    remember: z.literal(true).optional(),
  })
  .strict();

export const chatDecisionSchema = z
  .object({
    decision: z.enum(["confirm", "cancel"]),
    actionId: z.string().regex(/^[A-Za-z0-9_-]{8,32}$/),
    clientId,
  })
  .strict();

/** A tapped answer button under a bank payment question. */
export const chatChoiceSchema = z
  .object({
    choice: z.string().regex(/^b:[0-9a-f-]{36}:(?:c\d|t|s|r|l|b|p|i)$/i)
      // Which category a merchant goes under: "m:<card>:Transport", or "*" for the full list.
      .or(z.string().regex(/^m:[A-Za-z0-9_-]{1,80}:(?:\*|[\p{L}\p{N}][\p{L}\p{N} &'’().,/-]{0,39})$/iu))
      // Whether a text repeats an earlier one: "d:<text>:<earlier>", "d:<text>:-" for a separate payment, or "d:<text>:+" for a move of their own.
      .or(z.string().regex(/^d:[0-9a-f-]{36}:(?:[0-9a-f-]{36}|-|\+)$/i)),
    clientId,
    replyToPayment,
    /** The "Always for …" switch was on: remember this answer for the payee. */
    remember: z.literal(true).optional(),
  })
  .strict();
