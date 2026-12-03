import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/lib/ai/operator-alert", () => ({ alertOperator: vi.fn() }));

import { chatCompletion, interpretMessage, meteredCompletion } from "@/lib/ai/model";
import { callCost, modelFamily, type ModelCall, type ModelMeter } from "@/lib/backoffice/model-use";
import { logError } from "@/lib/log";

const settings = { apiKey: "sk-test-key", model: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5" };
const OWNER = "00000000-0000-4000-8000-000000000001";

function claudeReply(text: string, usage: Record<string, number> = { input_tokens: 1200, output_tokens: 80, cache_creation_input_tokens: 300, cache_read_input_tokens: 4000 }): Response {
  return Response.json({ id: "msg_test", type: "message", role: "assistant", model: settings.model, content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage });
}
const apiError = (status: number) => Response.json({ type: "error", error: { type: "api_error", message: "error" } }, { status });

function meter(record: ModelMeter["record"] = async () => undefined) {
  const calls: ModelCall[] = [];
  const spy = vi.fn(async (call: ModelCall) => { calls.push(call); await record(call); });
  return { meter: { ownerId: OWNER, purpose: "voice" as const, record: spy }, calls, spy };
}

describe("recording Claude calls", () => {
  it("records one call with its tokens once the reply is back", async () => {
    const { meter: m, calls } = meter();
    const reply = await chatCompletion(settings, [{ role: "user", content: "hi" }], { meter: m }, (async () => claudeReply('{"reply":"hello"}')) as typeof fetch);
    expect(reply).toBe('{"reply":"hello"}');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      ownerId: OWNER, purpose: "voice", model: "claude-haiku-5-5", outcome: "ok",
      tokens: { input: 1200, output: 80, cacheWrite: 300, cacheRead: 4000 },
    });
    expect(calls[0].latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("records a failed call once, with its kind and no tokens, and still fails", async () => {
    const { meter: m, calls } = meter();
    await expect(chatCompletion(settings, [{ role: "user", content: "hi" }], { meter: m }, (async () => apiError(429)) as typeof fetch)).rejects.toMatchObject({ code: "rate_limit" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ outcome: "rate_limit", tokens: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 } });
  });

  it("keeps the tokens of a reply that couldn't be used, since they were paid for", async () => {
    const { meter: m, calls } = meter();
    await expect(chatCompletion(settings, [{ role: "user", content: "hi" }], { meter: m }, (async () => claudeReply("")) as typeof fetch)).rejects.toMatchObject({ code: "invalid" });
    expect(calls).toEqual([expect.objectContaining({ outcome: "invalid", tokens: expect.objectContaining({ input: 1200, output: 80 }) })]);
  });

  it("still returns the reply when recording fails", async () => {
    const { meter: m, spy } = meter(async () => { throw new Error("database is down"); });
    const reply = await chatCompletion(settings, [{ role: "user", content: "hi" }], { meter: m }, (async () => claudeReply('{"reply":"hello"}')) as typeof fetch);
    expect(reply).toBe('{"reply":"hello"}');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith("model_call_record", expect.any(Error));
  });

  it("records a chat turn against the person who sent it", async () => {
    const calls: ModelCall[] = [];
    const complete = meteredCompletion({ ownerId: OWNER, purpose: "chat", record: async (call) => { calls.push(call); } });
    const action = await interpretMessage(settings, { ownerId: OWNER, text: "help", timezone: "Africa/Accra", currency: "GHS", now: new Date("2026-12-03T09:00:00Z"), recent: [] },
      (async () => claudeReply(JSON.stringify({ type: "help" }))) as typeof fetch, complete);
    expect(action.type).toBe("help");
    expect(calls).toEqual([expect.objectContaining({ ownerId: OWNER, purpose: "chat", outcome: "ok" })]);
  });

  it("sends nothing about the meter to Claude", async () => {
    const fetchImpl = vi.fn(async () => claudeReply('{"reply":"hello"}'));
    await chatCompletion(settings, [{ role: "user", content: "hi" }], { meter: meter().meter }, fetchImpl as unknown as typeof fetch);
    const body = String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(body).not.toContain(OWNER);
    expect(body).not.toContain("meter");
  });
});

describe("what a call costs", () => {
  it("prices the everyday and careful models per million tokens, with cache writes and reads", () => {
    expect(modelFamily("claude-haiku-5-5")).toBe("everyday");
    expect(modelFamily("claude-sonnet-5-5")).toBe("careful");
    // 1M input at $0.10 + 1M output at $0.50
    expect(callCost("claude-haiku-5-5", { input: 1_000_000, output: 1_000_000, cacheWrite: 0, cacheRead: 0 })).toBeCloseTo(0.6, 10);
    // Cache writes are 1.25× input, reads 0.1× input.
    expect(callCost("claude-haiku-5-5", { input: 0, output: 0, cacheWrite: 1_000_000, cacheRead: 1_000_000 })).toBeCloseTo(0.125 + 0.01, 10);
    expect(callCost("claude-sonnet-5-5", { input: 1_000_000, output: 100_000, cacheWrite: 0, cacheRead: 0 })).toBeCloseTo(2 + 1, 10);
  });

  it("prices a model it doesn't know as the careful one, so cost is never understated", () => {
    expect(callCost("claude-new-model", { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 })).toBeCloseTo(2, 10);
  });
});
