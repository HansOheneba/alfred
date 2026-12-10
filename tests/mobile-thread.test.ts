import { describe, expect, it } from "vitest";

import { chatChoiceSchema, chatDecisionSchema, chatTextSchema } from "@/lib/accounts/chat-request";
import { cardAnswers as serverCardAnswers } from "@/lib/finance/said-day";

import { cardAnswers, mergeThread, newClientId, type ChatMessage } from "../apps/mobile/src/lib/thread";

const message = (over: Partial<ChatMessage>): ChatMessage => ({ id: "m1", role: "assistant", text: "Hi", createdAt: "2026-12-10T10:00:00.000Z", clientId: null, ...over });

describe("the app's chat thread", () => {
  it("makes client ids the chat route accepts, for text, cards and choices", () => {
    for (let i = 0; i < 50; i++) {
      const clientId = newClientId();
      expect(chatTextSchema.safeParse({ text: "50 cedis on lunch", clientId }).success).toBe(true);
      expect(chatDecisionSchema.safeParse({ decision: "confirm", actionId: "abcdefgh12", clientId }).success).toBe(true);
      expect(chatChoiceSchema.safeParse({ choice: "d:00000000-0000-0000-0000-000000000000:-", clientId }).success).toBe(true);
    }
  });

  it("names a card's buttons the way the web does", () => {
    for (const text of ["Log GH₵ 50 on lunch?", "12 Dec hasn't come yet. Is this from last year?", "Before I log this: the Food card is still open. Save it or drop it?"]) {
      expect(cardAnswers(text)).toEqual(serverCardAnswers(text));
    }
  });

  it("replaces the person's pending message with the saved one instead of showing both", () => {
    const pending = message({ id: "ios_1", role: "user", text: "lunch 50", clientId: "ios_1", status: "sending", createdAt: "2026-12-10T10:00:01.000Z" });
    const saved = message({ id: "uuid-user", role: "user", text: "lunch 50", clientId: "ios_1", createdAt: "2026-12-10T10:00:00.500Z" });
    const reply = message({ id: "uuid-reply", text: "Saved.", clientId: "ios_1", createdAt: "2026-12-10T10:00:02.000Z" });
    const thread = mergeThread([message({}), pending], [saved, reply]);
    expect(thread.map((item) => item.id)).toEqual(["m1", "uuid-user", "uuid-reply"]);
    expect(thread[1].status).toBeUndefined();
  });

  it("updates a message it already has rather than adding it twice", () => {
    const thread = mergeThread([message({ text: "old" })], [message({ text: "new" })]);
    expect(thread).toHaveLength(1);
    expect(thread[0].text).toBe("new");
  });
});
