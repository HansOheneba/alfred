/**
 * Which texts may leave the phone, and how they are cleaned first. The iPhone
 * Shortcut runs these exact patterns (generated into shortcuts/sms-filter.json),
 * and the server runs them again, so a changed Shortcut can't send more.
 *
 * Every pattern is written for both JavaScript and the ICU engine behind iOS
 * Shortcuts: no inline flags, no named groups, bounded lookbehind only. All
 * are matched case-insensitively.
 */

/** A currency followed by its amount: "GHS 1,250.00", "GH₵50", "GHS:20". */
const AMOUNT = String.raw`(?:GHS|GHC|GH₵|GH¢|CEDIS?)\s*:?\s*\d[\d,]*(?:\.\d+)?`;
/** Any character, but never across a balance, so a balance amount can't stand in for the payment's own. */
const NOT_BALANCE = String.raw`(?:(?!bal)[\s\S])`;

export type PaymentPhrase = {
  id: string;
  /** "tested": a real provider format with fixtures in tests. "best_effort": generic Ghana bank wording. */
  coverage: "tested" | "best_effort";
  pattern: string;
};

/** A payment wording with its own amount attached. A text needs one of these to leave the phone. */
export const PAYMENT_PHRASES: readonly PaymentPhrase[] = [
  { id: "momo-payment-made", coverage: "tested", pattern: String.raw`Payment made for ${AMOUNT}` },
  { id: "momo-payment-received", coverage: "tested", pattern: String.raw`Payment received for ${AMOUNT}` },
  { id: "momo-payment-for", coverage: "tested", pattern: String.raw`Payment for ${AMOUNT}\s*to\b` },
  { id: "momo-payment-completed", coverage: "tested", pattern: String.raw`Your payment of ${AMOUNT}\s+to\b` },
  { id: "absa-debited-credited", coverage: "tested", pattern: String.raw`${AMOUNT}\s+has been (?:debited|credited)\b` },
  { id: "absa-transfer", coverage: "tested", pattern: String.raw`Transfer of ${AMOUNT}\s+from your account` },
  { id: "absa-card-hold", coverage: "tested", pattern: String.raw`Transaction of (?:[A-Z]{3}\s*\d[\d,]*(?:\.\d+)?\s+equivalent to\s+)?${AMOUNT}\s+earmarked` },
  { id: "gcb-prepaid-card", coverage: "tested", pattern: String.raw`(?:debited with\s+amount|credited with an amount) of\s*:?\s*\d[\d,]*(?:\.\d+)?\s*(?:GHANA CEDIS|GHS)` },
  { id: "gcb-visa-card", coverage: "tested", pattern: String.raw`card has been debited\s*${AMOUNT}` },
  { id: "hubtel-deposited", coverage: "tested", pattern: String.raw`${AMOUNT}\s+was deposited into your Hubtel wallet` },
  { id: "hubtel-withdrawn", coverage: "tested", pattern: String.raw`${AMOUNT}\s+was withdrawn from your Hubtel wallet` },
  { id: "hubtel-sent-you", coverage: "tested", pattern: String.raw`has sent you ${AMOUNT}` },
  // "MTN payment accepted. Cust Ref … Amt GHS 10.0": the amount right after the phrase, or on the Amt label that follows it.
  { id: "payee-confirmation", coverage: "tested", pattern: String.raw`\bpayment (?:accepted|made|completed|successful|received)\b[.:,]?\s*(?:(?:of|for)\s+)?(?:${NOT_BALANCE}{0,60}?\bAmt\b\.?\s*:?\s*)?${AMOUNT}` },
  { id: "refund-reversal", coverage: "best_effort", pattern: String.raw`\b(?:refund(?:ed)?|revers(?:al|ed))\b${NOT_BALANCE}{0,60}?${AMOUNT}|${AMOUNT}${NOT_BALANCE}{0,60}?\b(?:refunded|reversed|reversal|refund)\b` },
  { id: "credited-debited-with", coverage: "best_effort", pattern: String.raw`(?:has been|was) (?:credited|debited) with ${AMOUNT}` },
  { id: "credit-debit-alert", coverage: "best_effort", pattern: String.raw`\b(?:Credit|Debit) Alert\b${NOT_BALANCE}{0,80}?${AMOUNT}` },
  { id: "amt", coverage: "best_effort", pattern: String.raw`\bAmt\s*[:.]?\s*(?:${AMOUNT}|\d[\d,]*(?:\.\d+)?\s*(?:GHS|GHC))` },
  { id: "acct-debited-credited", coverage: "best_effort", pattern: String.raw`\bAcct\b${NOT_BALANCE}{0,80}?\b(?:debited|credited|Dr|Cr)\b${NOT_BALANCE}{0,40}?${AMOUNT}` },
  { id: "transfer-of", coverage: "best_effort", pattern: String.raw`\btransfer of ${AMOUNT}` },
  { id: "cash-out-in", coverage: "best_effort", pattern: String.raw`\bcash (?:out|in)\b${NOT_BALANCE}{0,30}?${AMOUNT}` },
  { id: "withdrawal-deposit", coverage: "best_effort", pattern: String.raw`\b(?:withdrawal|deposit)\b${NOT_BALANCE}{0,30}?${AMOUNT}` },
  { id: "you-have", coverage: "best_effort", pattern: String.raw`\bYou have (?:received|sent|paid|bought|withdrawn|deposited) ${AMOUNT}` },
  { id: "amount-sent", coverage: "best_effort", pattern: String.raw`${AMOUNT}\s+(?:sent to|received from|paid to|transferred to)\b` },
  // Seen on a real phone and dropped there before these: a MoMo loan paid in, a wallet pull, a merchant's receipt.
  { id: "loan-paid-in", coverage: "tested", pattern: String.raw`\bLoan of ${AMOUNT}\s+was paid into\b` },
  { id: "sent-to-your-account", coverage: "tested", pattern: String.raw`\bhas sent ${AMOUNT}\s+to your account\b` },
  { id: "your-payment-received", coverage: "tested", pattern: String.raw`\bYour payment of ${AMOUNT}\s+has been (?:received|completed|successful)\b` },
];

/** One-time codes, PINs and passwords. Such a text never leaves the phone, whatever else it says. */
export const CREDENTIAL_PATTERN = String.raw`\b(?:OTP|one[- ]?time|verification|verify|passcode|password|PIN)\b|\b(?:security|access|auth\w*|confirmation|login|reset|sign[- ]?in|your)\s+code\b|\bcode\s*(?:is|:)`;

/**
 * A run of six or more digits that isn't an amount or a transaction ID, kept
 * to its last four: "233241234567" becomes "****4567". Transaction IDs stay
 * whole because duplicates and refunds are matched on them.
 */
export const LONG_DIGITS = {
  pattern: String.raw`(?<![\d.,])(?<!(?:GHS|GHC|GH₵|GH¢|USD|transaction id|txn ?id|trans id)[\s:.#]{0,3})\d{2,}(\d{4})(?![\d,]|\.\d)`,
  replacement: "****$1",
} as const;

/** All payment phrases as one alternation, the form the Shortcut matches. */
export const PAYMENT_PATTERN = PAYMENT_PHRASES.map((phrase) => `(?:${phrase.pattern})`).join("|");

const credential = new RegExp(CREDENTIAL_PATTERN, "i");
const phrases = PAYMENT_PHRASES.map((phrase) => ({ ...phrase, regex: new RegExp(phrase.pattern, "i") }));
const longDigits = new RegExp(LONG_DIGITS.pattern, "gi");

export type DropReason = "credential" | "no_payment_phrase";
export type SmsScreen =
  | { kind: "payment"; text: string; phrase: PaymentPhrase["id"] }
  | { kind: "dropped"; reason: DropReason };

export function maskLongDigits(text: string): string {
  return text.replace(longDigits, LONG_DIGITS.replacement);
}

/** The phone's check, run again on the server: a payment text comes back cleaned, anything else is dropped. */
export function screenSmsText(text: string): SmsScreen {
  if (credential.test(text)) return { kind: "dropped", reason: "credential" };
  const phrase = phrases.find((item) => item.regex.test(text));
  if (!phrase) return { kind: "dropped", reason: "no_payment_phrase" };
  return { kind: "payment", text: maskLongDigits(text), phrase: phrase.id };
}

/** The patterns the Shortcut runs, written to shortcuts/sms-filter.json by scripts/export-sms-filter.ts. */
export function shortcutFilter() {
  return {
    credential: CREDENTIAL_PATTERN,
    payment: PAYMENT_PATTERN,
    mask: LONG_DIGITS,
    phrases: PAYMENT_PHRASES.map(({ id, coverage }) => ({ id, coverage })),
  };
}
