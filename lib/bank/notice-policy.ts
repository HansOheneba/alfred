import type { BankMessage } from "./store";

/** Captured payment notices stay open until explained or positively matched.
 * Historical exclusions and explicit manual accounting operations are separate. */
export function isUnresolvedPaymentNotice(message: Pick<BankMessage, "channel" | "status" | "direction">): boolean {
  return ["mac", "shortcut"].includes(message.channel) && message.status === "needs_label" && ["in", "out"].includes(message.direction);
}

export const PAYMENT_NOTICE_STAYS_PENDING = "I'll keep this payment pending until you tell me what it was for.";

/** A direct dismissal request is not a classification, even if a model could
 * interpret it as the legacy skip label. New-topic handling remains separate. */
export function isPaymentSkipRequest(text: string): boolean {
  return /^(?:(?:please|just)\s+)*(?:skip|ignore|dismiss)(?:\s+(?:it|this|that|this\s+(?:payment|notice|alert)|that\s+(?:payment|notice|alert)|the\s+(?:payment|notice|alert)|all(?:\s+of\s+them)?|them))?(?:\s+(?:for\s+now|please))?\s*[.!]*$/i.test(text.trim()) ||
    /^(?:(?:please|just)\s+)*leave\s+(?:it|this|that|this\s+payment|that\s+payment)\s+out(?:\s+for\s+now)?\s*[.!]*$/i.test(text.trim());
}

/**
 * Saying a logged payment isn't real: a late or repeated text, one that never
 * went through, or a plain "remove it". Not a purpose answer, and not a
 * request to log anything new.
 */
export function disputesPayment(text: string): boolean {
  const said = text.trim().toLowerCase().replace(/[’']/g, "'");
  if (said.length > 240) return false;
  return /\b(?:not|isn'?t|wasn'?t)\s+(?:an?\s+)?(?:actual|real|new|genuine)\s+(?:payment|transaction|one)\b/.test(said) ||
    /\b(?:didn'?t|did\s+not|never)\s+(?:actually\s+)?(?:happen|go\s+through|come\s+through|went\s+through|pay)\b/.test(said) ||
    /\b(?:late|old|delayed|repeated|duplicate)\s+(?:(?:payment|bank|momo|transfer)\s+)?(?:sms|text|message|notification|notice|alert)\b/.test(said) ||
    // "That was a duplicate", "this one's an old payment": the alert itself, called a repeat.
    /^(?:(?:no|oh no|oops|wait)[,!\s]+)?(?:(?:it|this|that)(?:\s+(?:one|payment|transaction|transfer))?(?:'s|\s+(?:is|was))\s+(?:just\s+)?(?:an?\s+)?(?:duplicate|repeat|double|(?:late|old|delayed)\s+(?:payment|transaction|one|transfer))|(?:it|this|that)(?:\s+(?:one|payment))?\s+(?:came|showed\s+up|was\s+logged)\s+twice)(?:\s+(?:of\s+(?:an?\s+)?(?:earlier|older|previous)\s+(?:one|payment)|from\s+(?:earlier|before|yesterday|last\s+week)))?\s*[.!]*$/.test(said) ||
    /\b(?:already\s+(?:logged|recorded|counted|saved)|counted\s+twice|logged\s+twice|double\s+counted)\b/.test(said) ||
    /^(?:(?:please|pls|just)\s+)*(?:remove|delete|undo)\s+(?:it|(?:this|that|the)(?:\s+(?:one|payment|record|entry|transaction|transfer|notice|alert))?)(?:\s+please)?\s*[.!]*$/.test(said);
}
