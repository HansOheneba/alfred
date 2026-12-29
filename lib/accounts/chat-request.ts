import { z } from "zod";

import { isClientMessageId } from "@/lib/accounts/messages";
import { LIMITS } from "@/lib/config";

const clientId = z.string().refine(isClientMessageId, "Invalid message id.");
const replyToPayment = z.object({ bankMessageId: z.string().uuid(), requiresPurpose: z.boolean() }).strict().nullable().optional();

export const chatTextSchema = z
  .object({
    text: z.string().trim().min(1).max(LIMITS.maxUserTextChars),
    clientId,
    replyToPayment,
    newTopic: z.literal(true).optional(),
    ask: z.literal(true).optional(),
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

export const chatChoiceSchema = z
  .object({
    choice: z.string().regex(/^b:[0-9a-f-]{36}:(?:c\d|t|s|r|l|b|p|i)$/i)
      .or(z.string().regex(/^m:[A-Za-z0-9_-]{1,80}:(?:\*|[\p{L}\p{N}][\p{L}\p{N} &'’().,/-]{0,39})$/iu))
      .or(z.string().regex(/^d:[0-9a-f-]{36}:(?:[0-9a-f-]{36}|-|\+)$/i)),
    clientId,
    replyToPayment,
    remember: z.literal(true).optional(),
  })
  .strict();
