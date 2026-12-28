import { describe, expect, it } from "vitest";

import type { ChatMessage } from "../apps/mobile/src/lib/thread";
import { packCopy, unpackCopy } from "../apps/mobile/src/lib/thread-copy";

const API = "https://alfred.example";
const message = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({ id, role: "assistant", text: id, channel: "web", createdAt: "2026-12-10T10:00:00.000Z", clientId: null, status: "sent", ...over });

describe("the thread's copy on the phone", () => {
  it("gives back the last forty messages to the same person on the same server", () => {
    const thread = Array.from({ length: 50 }, (_, index) => message(`m${index}`));
    const kept = unpackCopy(packCopy("ama", API, thread), "ama", API);
    expect(kept.map(({ id }) => id)).toEqual(thread.slice(10).map(({ id }) => id));
  });

  it("gives nothing to anyone else, for another server, or from a damaged file", () => {
    const copy = packCopy("ama", API, [message("m1")]);
    expect(unpackCopy(copy, "kofi", API)).toEqual([]);
    expect(unpackCopy(copy, "ama", "https://staging.example")).toEqual([]);
    expect(unpackCopy(copy.slice(0, 40), "ama", API)).toEqual([]);
    expect(unpackCopy("null", "ama", API)).toEqual([]);
  });

  it("leaves out what never got through, and any photo's place on the phone", () => {
    const copy = packCopy("ama", API, [message("m1", { photo: "file:///photo.jpg" }), message("m2", { status: "sending" }), message("m3", { status: "failed" })]);
    expect(unpackCopy(copy, "ama", API).map(({ id }) => id)).toEqual(["m1"]);
    expect(copy).not.toContain("photo.jpg");
  });
});
