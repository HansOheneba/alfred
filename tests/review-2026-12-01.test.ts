import { describe, expect, it } from "vitest";

import { talksOfSaving } from "@/lib/ai/voice";
import { aboveLimit } from "@/lib/conversation/amounts-said";
import { overLimit } from "@/lib/conversation/turn";
import { simpleLog } from "@/lib/finance/simple-log";

describe("daily review 2026-12-01", () => {
  it("leaves amounts written with a scale word to the model instead of reading 1mil as 1", () => {
    for (const text of ["Spent 1mil on water", "5 billion shares", "2k lunch", "spent 3 million on rent", "paid 4 grand for school fees"]) {
      expect(simpleLog(text, "GHS"), text).toBeNull();
    }
    expect(simpleLog("spent 30 on lunch", "GHS")?.amount).toBe("30.00");
    expect(simpleLog("okada 7", "GHS")?.amount).toBe("7.00");
  });

  it("treats a chat reply that opens like a save receipt, or shows Confirm or cancel, as talk of saving", () => {
    expect(talksOfSaving("Saved, Ama: GH₵500.00 came in today as income.")).toBe(true);
    expect(talksOfSaving("Recorded: GH₵20.00 for lunch.")).toBe(true);
    expect(talksOfSaving("Shall I save GH₵50.00 as income for today? Confirm or cancel.")).toBe(true);
    expect(talksOfSaving("Savings goals help you plan ahead.")).toBe(false);
  });

  it("spots amounts bigger than one entry can hold, but not phone numbers", () => {
    for (const text of ["received 5 billion today", "spent 99999999999 on a yacht", "QA 1e12", "GH₵5,000,000,000.00", "3 trillion"]) expect(aboveLimit(text), text).toBe(true);
    for (const text of ["spent 1mil on water", "9999999.99", "sent 50 to 0241234567", "got paid 2000"]) expect(aboveLimit(text), text).toBe(false);
  });

  it("swaps a chat or clarify offer to save an over-limit amount for one that says the most", () => {
    const offer = overLimit({ type: "clarify", question: "Shall I record GH₵5,000,000,000.00 as salary received today?" }, "Salary", "GHS");
    expect(offer).toMatchObject({ type: "chat" });
    expect(offer && "message" in offer ? offer.message : "").toMatch(/9,999,999\.99.*Nothing was saved/);
    expect(overLimit({ type: "chat", message: "Saved, Ama: GH₵5,000,000,000.00 came in today." }, "uhh confirm", "GHS")).not.toBeNull();
    expect(overLimit({ type: "chat", message: "Nothing was saved from that. Tell me the amount and what it was for." }, "received 5 billion today", "GHS")).not.toBeNull();
    // A question about a big number that offers no save is left alone.
    expect(overLimit({ type: "chat", message: "A billion is a thousand million." }, "how much is 1 billion", "GHS")).toBeNull();
    // A real save is never swapped.
    expect(overLimit({ type: "create_transaction", explicit: true, transactions: [] } as never, "received 5 billion", "GHS")).toBeNull();
  });
});
