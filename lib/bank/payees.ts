/**
 * What Alfred knows about who a payment went to before anyone tells him.
 *
 * Some "payees" are really channels: a MoMo payment to TELECEL PUSH is money
 * sent to a Telecel Cash number on another network, so the text never names
 * the person. Others are well-known shops: never people, but what was bought there is asked, not guessed.
 */

export type PayeeKind =
  | { kind: "channel"; channel: string }
  | { kind: "merchant"; label: string }
  | { kind: "person" };

const CHANNELS: [RegExp, string][] = [
  [/\btelecel\b|\bvodafone\b/i, "a Telecel Cash number"],
  [/\bairtel\s*tigo\b|\bat\s*(?:push|money)\b/i, "an AirtelTigo Money number"],
  [/\bgh-?link\b|\bgips\b|\bbank\b|\bto account\b/i, "a bank account"],
  [/\bmerchant\b|\bmomopay\b|\bpay ?point\b/i, "a MoMo merchant"],
];

const MERCHANTS: [RegExp, string][] = [
  [/\becg\b|electricity company|\bnedco\b|prepaid power/i, "Electricity"],
  [/ghana water|\bgwcl\b/i, "Water bill"],
  [/broadband|\bfib(?:re|er)\b|\bwifi\b/i, "Home internet"],
  [/\bairtime\b|data bundle|\bbundle\b|internet/i, "Airtime and data"],
  [/\bdstv\b|\bgotv\b|multichoice|netflix|spotify|showmax|apple\.com|icloud|youtube/i, ""],
  [/deepseek|openai|chatgpt|anthropic|claude\.ai|google ?one|cursor\.com|github/i, ""],
  [/pro-?park|\bparking\b/i, "Parking"],
  [/\boraimo\b/i, "Phone accessories"],
  [/chris ?maison/i, ""],
  [/\buber\b|\bbolt\b|\byango\b|\btaxify\b/i, ""],
  [/\bkfc\b|papaye|chicken republic|\bpizza\b|domino|starbites|jumia food|glovo|chowdeck/i, ""],
  [/shoprite|max ?mart|\bmelcom\b|palace mall|china mall|game stores?/i, ""],
];

export function classifyPayee(counterparty: string): PayeeKind {
  const name = counterparty.trim();
  if (!name) return { kind: "person" };
  for (const [pattern, label] of MERCHANTS) {
    if (pattern.test(name)) return { kind: "merchant", label };
  }
  for (const [pattern, channel] of CHANNELS) {
    if (pattern.test(name)) return { kind: "channel", channel };
  }
  return { kind: "person" };
}
