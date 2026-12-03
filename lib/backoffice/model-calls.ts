import type { SupabaseSettings } from "@/lib/config";
import type { ModelCall, ModelMeter, ModelPurpose } from "@/lib/backoffice/model-use";
import { query } from "@/lib/supabase/connection";

export const INSERT_MODEL_CALL = `insert into public.model_calls
  (owner_id, purpose, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, latency_ms, outcome)
  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)`;

const whole = (value: number) => Math.max(0, Math.round(Number.isFinite(value) ? value : 0));

/** Saves one Claude call to model_calls. */
export function modelCallRecorder(settings: SupabaseSettings): ModelMeter["record"] {
  return async (call: ModelCall) => {
    await query(settings, INSERT_MODEL_CALL, [
      call.ownerId, call.purpose, call.model.slice(0, 64),
      whole(call.tokens.input), whole(call.tokens.output), whole(call.tokens.cacheWrite), whole(call.tokens.cacheRead),
      whole(call.latencyMs), call.outcome,
    ]);
  };
}

/** A meter for one person's calls of one kind, or none when there is no database to record to. */
export function modelMeter(settings: SupabaseSettings | null | undefined, ownerId: string | null, purpose: ModelPurpose): ModelMeter | undefined {
  return settings ? { ownerId, purpose, record: modelCallRecorder(settings) } : undefined;
}
