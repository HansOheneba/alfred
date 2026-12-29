
const AMOUNT = String.raw`(?:GHS|GHC|GH₵|GH¢|CEDIS?)\s*:?\s*\d[\d,]*(?:\.\d+)?`;
const NOT_BALANCE = String.raw`(?:(?!bal)[\s\S])`;

export type PaymentPhrase = {
  id: string;
  coverage: "tested" | "best_effort";
  pattern: string;
};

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
  { id: "loan-paid-in", coverage: "tested", pattern: String.raw`\bLoan of ${AMOUNT}\s+was paid into\b` },
  { id: "sent-to-your-account", coverage: "tested", pattern: String.raw`\bhas sent ${AMOUNT}\s+to your account\b` },
  { id: "your-payment-received", coverage: "tested", pattern: String.raw`\bYour payment of ${AMOUNT}\s+has been (?:received|completed|successful)\b` },
];

export const CREDENTIAL_PATTERN = String.raw`\b(?:OTP|one[- ]?time|verification|verify|passcode|password|PIN)\b|\b(?:security|access|auth\w*|confirmation|login|reset|sign[- ]?in|your)\s+code\b|\bcode\s*(?:is|:)`;

export const LONG_DIGITS = {
  pattern: String.raw`(?<![\d.,])(?<!(?:GHS|GHC|GH₵|GH¢|USD|transaction id|txn ?id|trans id)[\s:.#]{0,3})\d{2,}(\d{4})(?![\d,]|\.\d)`,
  replacement: "****$1",
} as const;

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

export function screenSmsText(text: string): SmsScreen {
  if (credential.test(text)) return { kind: "dropped", reason: "credential" };
  const phrase = phrases.find((item) => item.regex.test(text));
  if (!phrase) return { kind: "dropped", reason: "no_payment_phrase" };
  return { kind: "payment", text: maskLongDigits(text), phrase: phrase.id };
}

export function shortcutFilter() {
  return {
    credential: CREDENTIAL_PATTERN,
    payment: PAYMENT_PATTERN,
    mask: LONG_DIGITS,
    phrases: PAYMENT_PHRASES.map(({ id, coverage }) => ({ id, coverage })),
  };
}
