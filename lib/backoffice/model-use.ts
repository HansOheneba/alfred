import type { AiErrorCode } from "@/lib/errors";

/** What a Claude call was for. */
export const MODEL_PURPOSES = ["chat", "bank_text", "screenshot", "voice"] as const;
export type ModelPurpose = (typeof MODEL_PURPOSES)[number];

/** How a call ended: answered, or the kind of error it hit. */
export type ModelOutcome = "ok" | AiErrorCode;

export type ModelTokens = { input: number; output: number; cacheWrite: number; cacheRead: number };

/** One Claude call as the team sees it: tokens and how it went, never what was said. */
export type ModelCall = {
  ownerId: string | null;
  purpose: ModelPurpose;
  model: string;
  tokens: ModelTokens;
  latencyMs: number;
  outcome: ModelOutcome;
};

/** Passed to a model call so it records itself once, after it ends. */
export type ModelMeter = {
  ownerId: string | null;
  purpose: ModelPurpose;
  record: (call: ModelCall) => Promise<void>;
};

/** The two models Alfred uses: everyday turns, and turns that need more care. */
export type ModelFamily = "everyday" | "careful";

/** US dollars per million tokens. Cache writes cost 1.25× input, cache reads 0.1× input. */
const PRICES: Record<ModelFamily, { input: number; output: number }> = {
  everyday: { input: 0.1, output: 0.5 },
  careful: { input: 2, output: 10 },
};

/** Haiku is the everyday model; anything else is priced as the careful one, so cost is never understated. */
export function modelFamily(model: string): ModelFamily {
  return /haiku/i.test(model) ? "everyday" : "careful";
}

/** What a call cost in US dollars, worked out from its tokens. An estimate: Anthropic's bill is the real number. */
export function callCost(model: string, tokens: ModelTokens): number {
  const price = PRICES[modelFamily(model)];
  return (
    tokens.input * price.input +
    tokens.cacheWrite * price.input * 1.25 +
    tokens.cacheRead * price.input * 0.1 +
    tokens.output * price.output
  ) / 1_000_000;
}

export const NO_TOKENS: ModelTokens = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
