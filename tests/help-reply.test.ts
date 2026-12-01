import { describe, expect, it } from "vitest";

import { helpText } from "@/lib/telegram/messages";

describe("what Alfred can do", () => {
  it("answers without a link or a fixed currency", () => {
    const text = helpText();
    expect(text).not.toMatch(/https?:\/\/|\.com/);
    expect(text).not.toMatch(/GH₵|GHS|\$/);
    expect(text).not.toMatch(/dashboard/i);
  });
});
