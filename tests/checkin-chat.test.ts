import { describe, expect, it } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { keepAskingText, nothingReply, postKeepAnswer, postNothingToLog } from "@/lib/reminders/checkin-chat";
import type { TransactionRecord } from "@/lib/finance/types";

// A synthetic person; nothing reaches a real account.
const OWNER = "00000000-0000-4000-8000-0000000000c1";
// Thursday 19 Nov 2026; the week starts Monday 16 Nov.
const TODAY = "2026-11-19";

const spend = (date: string, amount: string, category = "Eating out"): TransactionRecord => ({
  transactionId: `t-${date}-${amount}`, createdAt: `${date}T10:00:00.000Z`, transactionDate: date, userId: OWNER,
  type: "expense", amount, currency: "GHS", category, description: "", paymentMethod: "", notes: "",
  status: "active", updatedAt: `${date}T10:00:00.000Z`, sourceUpdateId: "", rowNumber: 1,
});
const reply = (transactions: TransactionRecord[]) => nothingReply({ transactions, userId: OWNER, currency: "GHS", today: TODAY });

describe("Alfred's reply to \"Nothing to log\"", () => {
  it("shows today when something was logged today", () => {
    const answer = reply([spend(TODAY, "40"), spend("2026-11-17", "90")]);
    expect(answer.text).toBe("All right, nothing new. Here’s today so far:");
    expect(answer.chart).toMatchObject({ by: "category", totalMinor: 4000 });
  });

  it("shows the week when today is empty", () => {
    const answer = reply([spend("2026-11-16", "70"), spend("2026-11-18", "96")]);
    expect(answer.text).toBe("All right, nothing today. Here’s your week so far:");
    expect(answer.chart).toMatchObject({ by: "day", totalMinor: 16600 });
  });

  it("shows the month when the week is empty", () => {
    const answer = reply([spend("2026-11-03", "250")]);
    expect(answer.text).toBe("All right, nothing today. Here’s your month so far:");
    expect(answer.chart).toMatchObject({ totalMinor: 25000 });
  });

  it("just answers someone with nothing logged", () => {
    expect(reply([])).toEqual({ text: "All right, nothing today." });
    // Last month and money put aside don't count as spending this month.
    expect(reply([spend("2026-10-28", "80"), spend("2026-11-18", "500", "Savings")])).toEqual({ text: "All right, nothing today." });
  });
});

describe("the chat after \"Nothing to log\"", () => {
  it("names only the check-ins still to come", () => {
    expect(keepAskingText(["commute", "evening"])).toBe("Should I still check in this afternoon and this evening?");
    expect(keepAskingText(["evening"])).toBe("Should I still check in this evening?");
  });

  it("posts their answer, Alfred's reply and the question, once", async () => {
    const log = new MemoryMessageLog();
    const answer = { date: TODAY, slot: "morning" as const, later: ["commute" as const, "evening" as const] };
    const words = reply([spend("2026-11-18", "96")]);
    await postNothingToLog(log, OWNER, answer, words);
    await postNothingToLog(log, OWNER, answer, words);
    const messages = await log.listRecent(OWNER, 10);
    expect(messages.map((message) => [message.role, message.body])).toEqual([
      ["user", "Nothing to log"],
      ["assistant", "All right, nothing today. Here’s your week so far:"],
      ["assistant", "Should I still check in this afternoon and this evening?"],
    ]);
    expect(messages[1].chart).toMatchObject({ kind: "chart", totalMinor: 9600 });
    expect(messages[2].checkinAsk).toEqual({ date: TODAY, slots: ["commute", "evening"] });
  });

  it("asks nothing after the last check-in of the day", async () => {
    const log = new MemoryMessageLog();
    await postNothingToLog(log, OWNER, { date: TODAY, slot: "evening", later: [] }, reply([]));
    const messages = await log.listRecent(OWNER, 10);
    expect(messages.map((message) => message.body)).toEqual(["Nothing to log", "All right, nothing today."]);
    expect(messages.some((message) => message.checkinAsk)).toBe(false);
  });

  it("answers Yes and No in plain words", async () => {
    const log = new MemoryMessageLog();
    await postKeepAnswer(log, OWNER, TODAY, true, ["commute", "evening"]);
    await postKeepAnswer(log, OWNER, "2026-11-20", false, ["evening"]);
    expect((await log.listRecent(OWNER, 10)).map((message) => message.body)).toEqual([
      "Yes", "Okay, I’ll check in this afternoon and this evening.",
      "No, skip today", "Okay, no more check-ins today.",
    ]);
  });
});
