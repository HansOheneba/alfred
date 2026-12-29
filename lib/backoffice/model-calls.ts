import { turnPass, type TurnPass } from "@/lib/ai/daily-turns";
import type { SupabaseSettings } from "@/lib/config";
import type { ModelCall, ModelMeter, ModelPurpose } from "@/lib/backoffice/model-use";
import { query } from "@/lib/supabase/connection";

export const INSERT_MODEL_CALL = `insert into public.model_calls
  (owner_id, purpose, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, latency_ms, outcome)
  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)`;

const whole = (value: number) => Math.max(0, Math.round(Number.isFinite(value) ? value : 0));

export function modelCallRecorder(settings: SupabaseSettings): ModelMeter["record"] {
  return async (call: ModelCall) => {
    await query(settings, INSERT_MODEL_CALL, [
      call.ownerId, call.purpose, call.model.slice(0, 64),
      whole(call.tokens.input), whole(call.tokens.output), whole(call.tokens.cacheWrite), whole(call.tokens.cacheRead),
      whole(call.latencyMs), call.outcome,
    ]);
  };
}

export function modelMeter(settings: SupabaseSettings | null | undefined, ownerId: string | null, purpose: ModelPurpose, pass?: TurnPass): ModelMeter | undefined {
  if (!settings) return undefined;
  const taken = pass ?? turnPass(settings);
  return { ownerId, purpose, record: modelCallRecorder(settings), allow: () => taken(ownerId) };
}
