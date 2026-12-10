
const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000 };

const NUMBER_WORD = [...Object.keys(UNITS), ...Object.keys(TENS), ...Object.keys(SCALES)].join("|");
const CURRENCY = String.raw`(?:cedis?|ghs|ghc|dollars?|usd|euros?|eur|gbp|naira|ngn|kes|ksh)`;
const THEN_CURRENCY = String.raw`\s+${CURRENCY}\b(?!\s*,?\s*(?:and\s+)?(?:(?:${NUMBER_WORD})\b|\d))`;
const MONEY_VERB = String.raw`(?:spent|spend|spending|paid|pay|cost|costs|costed|costing|bought\s+\S+\s+for|got\s+paid|received|earned|budget(?:\s+(?:of|is|to))?|saved|invested|charged|gave|sent)`;
const AFTER = String.raw`(?=\s*[.!]?\s*$|${THEN_CURRENCY}|\s+(?:on|for)\s+(?!(?:${NUMBER_WORD})\b|\d)\w)`;

const RUN = String.raw`(?:(?:a|\d+(?:\.\d+)?)(?=\s+(?:hundred|thousand)\b)|(?:${NUMBER_WORD})\b)(?:(?:\s+|-)(?:and\s+)?(?:${NUMBER_WORD})\b)*(?:\s+and\s+a\s+half\b)?`;

const AFTER_VERB = new RegExp(String.raw`(\b${MONEY_VERB}\s+)(${RUN})${AFTER}`, "gi");
const BEFORE_CURRENCY = new RegExp(String.raw`(?<!(?:\b(?:${NUMBER_WORD})|\d)[\s,-]*)(^|[\s(])(${RUN})(?=${THEN_CURRENCY})`, "gi");

export function wordsToNumber(words: string): number | null {
  const tokens = words.toLowerCase().replace(/-/g, " ").split(/\s+/).filter((token) => token && token !== "and");
  let half = false;
  if (tokens.slice(-2).join(" ") === "a half") { half = true; tokens.splice(-2, 2); }
  let total = 0, current = 0, seen = false, lastScale = Infinity, lastSmall = "";
  for (const [index, token] of tokens.entries()) {
    if (/^\d+(?:\.\d+)?$/.test(token) || token === "a") {
      if (index !== 0) return null;
      current = token === "a" ? 1 : Number(token);
      seen = true; lastSmall = "unit";
      continue;
    }
    if (token in UNITS) {
      if (lastSmall === "unit" || lastSmall === "teen" || lastSmall === "tens" && UNITS[token] >= 10) return null;
      current += UNITS[token]; seen = true; lastSmall = UNITS[token] >= 10 ? "teen" : "unit";
      continue;
    }
    if (token in TENS) {
      if (lastSmall) return null;
      current += TENS[token]; seen = true; lastSmall = "tens";
      continue;
    }
    if (token in SCALES) {
      const scale = SCALES[token];
      if (scale === 100) {
        if (current >= 100 || lastScale === 100 && current === 0) return null;
        current = (current || 1) * 100;
        lastScale = 100;
      } else {
        if (lastScale === 1000) return null;
        total += (current || 1) * 1000;
        current = 0;
        lastScale = 1000;
      }
      seen = true; lastSmall = "";
      continue;
    }
    return null;
  }
  if (!seen) return null;
  const value = total + current + (half ? 0.5 : 0);
  return Number.isFinite(value) ? value : null;
}

const numeral = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, ""));

export function withNumeralAmounts(text: string): string {
  const swap = (whole: string, before: string, words: string) => {
    if (/^\d+(?:\.\d+)?$/.test(words.trim())) return whole;
    const value = wordsToNumber(words);
    return value === null || value <= 0 ? whole : `${before}${numeral(value)}`;
  };
  return text.replace(AFTER_VERB, swap).replace(BEFORE_CURRENCY, swap);
}

const ANY_RUN = new RegExp(String.raw`(?<![\w-])(${RUN})`, "gi");

export function amountsInWords(text: string): number[] {
  return [...text.matchAll(ANY_RUN)].map((match) => wordsToNumber(match[1])).filter((value): value is number => value !== null && value > 0);
}

export function isSpendWithoutAmount(text: string): boolean {
  return /^\s*(?:i\s+)?(?:just\s+)?(?:spent|paid|bought|got\s+paid|received|earned|saved|gave|sent)\b/i.test(text) && !/\d/.test(withNumeralAmounts(text));
}
