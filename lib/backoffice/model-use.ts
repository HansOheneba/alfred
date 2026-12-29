import type { AiErrorCode } from "@/lib/errors";

export const MODEL_PURPOSES = ["chat", "bank_text", "screenshot", "voice"] as const;
export type ModelPurpose = (typeof MODEL_PURPOSES)[number];

export type ModelOutcome = "ok" | AiErrorCode;

export type ModelTokens = { input: number; output: number; cacheWrite: number; cacheRead: number };

export type ModelCall = {
  ownerId: string | null;
  purpose: ModelPurpose;
  model: string;
  tokens: ModelTokens;
  latencyMs: number;
  outcome: ModelOutcome;
};

export type ModelMeter = {
  ownerId: string | null;
  purpose: ModelPurpose;
  record: (call: ModelCall) => Promise<void>;
  allow?: () => Promise<void>;
};

export type ModelFamily = "everyday" | "careful";

const PRICES: Record<ModelFamily, { input: number; output: number }> = {
  everyday: { input: 0.1, output: 0.5 },
  careful: { input: 2, output: 10 },
};

export function modelFamily(model: string): ModelFamily {
  return /haiku/i.test(model) ? "everyday" : "careful";
}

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
