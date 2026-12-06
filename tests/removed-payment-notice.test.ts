// A payment message the server took back leaves an open Chat on the next read.
import { describe, expect, it } from "vitest";

import { mergeThread, withoutRemovedNotices, type ThreadMessage } from "@/lib/accounts/thread";

const message = (id: string, createdAt: string, clientId: string | null, role: ThreadMessage["role"] = "assistant"): ThreadMessage =>
  ({ id, role, text: id, channel: "web", createdAt, clientId, status: "sent" });

describe("a payment message taken back by the server", () => {
  const deposit = message("deposit", "2026-12-06T00:37:26Z", "bank_notice_deposit");
  const moneyIn = message("money-in", "2026-12-06T00:41:32Z", "bank_notice_momo");
  const moved = message("moved", "2026-12-06T00:41:57Z", "bank_notice_hubtel");

  it("leaves the open thread once a fresh read no longer has it", () => {
    const open = [deposit, moneyIn];
    expect(mergeThread(withoutRemovedNotices(open, [deposit, moved]), [deposit, moved]).map((item) => item.id)).toEqual(["deposit", "moved"]);
  });

  it("keeps older messages the read didn't reach, and everything that isn't a payment message", () => {
    const older = message("older", "2026-12-05T08:00:00Z", "bank_notice_older");
    const reply = message("reply", "2026-12-06T00:50:00Z", "turn-1");
    const sending = message("mine", "2026-12-06T00:51:00Z", "turn-2", "user");
    expect(withoutRemovedNotices([older, deposit, reply, sending], [deposit]).map((item) => item.id)).toEqual(["older", "deposit", "reply", "mine"]);
  });

  it("changes nothing when the read came back empty", () => {
    expect(withoutRemovedNotices([deposit, moneyIn], [])).toEqual([deposit, moneyIn]);
  });
});
