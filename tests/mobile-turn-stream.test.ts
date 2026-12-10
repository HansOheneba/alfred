import { describe, expect, it } from "vitest";

import { readTurnResponse, TURN_STREAM } from "../apps/mobile/src/lib/turn-stream";

/** A streamed response that arrives in the given pieces, split anywhere (even mid-line or mid-character). */
function streamed(pieces: (string | Uint8Array)[], contentType = `${TURN_STREAM}; charset=utf-8`) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(typeof piece === "string" ? encoder.encode(piece) : piece);
      controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": contentType } });
}

describe("the app's chat turn reader", () => {
  it("passes each step on, then returns the reply", async () => {
    const steps: string[] = [];
    const result = await readTurnResponse<{ text: string }>(
      streamed(['{"type":"step","text":"Reading your message"}\n', '{"type":"step","text":"Checking your budget"}\n{"type":"result","status":200,"body":{"ok":true,"text":"Done."}}\n']),
      (step) => steps.push(step),
    );
    expect(steps).toEqual(["Reading your message", "Checking your budget"]);
    expect(result).toEqual({ ok: true, payload: { ok: true, text: "Done." } });
  });

  it("joins lines and characters split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"type":"result","status":200,"body":{"text":"GH₵ 50 on food"}}\n');
    const cut = bytes.indexOf(0xe2) + 1; // inside the ₵
    const result = await readTurnResponse<{ text: string }>(streamed(['{"type":"st', 'ep","text":"Saving"}\n', bytes.slice(0, cut), bytes.slice(cut)]), () => {});
    expect(result.payload.text).toBe("GH₵ 50 on food");
  });

  it("reports a failed turn by the status inside the stream", async () => {
    const result = await readTurnResponse(streamed(['{"type":"result","status":429,"body":{"ok":false,"text":"Too many messages."}}\n']), () => {});
    expect(result).toEqual({ ok: false, payload: { ok: false, text: "Too many messages." } });
  });

  it("reads a plain JSON error the same way", async () => {
    const response = Response.json({ ok: false, text: "Sign in to talk to Alfred." }, { status: 401 });
    expect(await readTurnResponse(response, () => {})).toEqual({ ok: false, payload: { ok: false, text: "Sign in to talk to Alfred." } });
  });

  it("fails when the stream ends without a reply", async () => {
    await expect(readTurnResponse(streamed(['{"type":"step","text":"Thinking"}\n']), () => {})).rejects.toThrow("The reply ended before it arrived.");
  });
});
