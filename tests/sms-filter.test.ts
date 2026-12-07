import { describe, expect, it } from "vitest";

import { parseBankText } from "@/lib/bank/parse";
import { maskLongDigits, screenSmsText } from "@/lib/bank/sms-filter";
import { SMS_FILTER_TEXTS } from "./fixtures/sms-filter-texts";

describe("which texts count as payments", () => {
  it.each(SMS_FILTER_TEXTS)("$label", ({ text, phrase }) => {
    const screened = screenSmsText(text);
    if (phrase) expect(screened).toMatchObject({ kind: "payment", phrase });
    else expect(screened.kind).toBe("dropped");
  });

  it("says why a text was dropped", () => {
    expect(screenSmsText("Your verification code is 482913. Your GHS 20.00 balance top-up will follow.")).toEqual({ kind: "dropped", reason: "credential" });
    expect(screenSmsText("I still owe you the GHS 50 balance")).toEqual({ kind: "dropped", reason: "no_payment_phrase" });
  });
});

describe("masking long numbers", () => {
  it.each([
    ["a phone number", "to 233240000111 AKUA", "to ****0111 AKUA"],
    ["a local phone number", "call 0241234567.", "call ****4567."],
    ["a full account number", "Acct 1234567890123 debited", "Acct ****0123 debited"],
    ["an international number", "+15870000000 HK", "+****0000 HK"],
  ])("keeps the last four digits of %s", (_label, text, masked) => {
    expect(maskLongDigits(text)).toBe(masked);
  });

  it.each([
    ["an amount with decimals", "GHS 100000.00 credited"],
    ["an amount after the currency", "GHS1234567 credited"],
    ["an amount with commas", "GHS 1,250,000.00 credited"],
    ["a transaction ID", "Transaction ID: 52100000001."],
    ["a financial transaction ID", "Financial Transaction Id: 52100000004."],
    ["an Absa TxnID", "WALLET TxnID 17900000000001"],
    ["a short number", "account ending 1234"],
    ["a date and time", "as of 11/11/26 18:33 or 2026-11-24 20:23:55"],
  ])("leaves %s alone", (_label, text) => {
    expect(maskLongDigits(text)).toBe(text);
  });

  it("is safe to run twice, on the phone and again on the server", () => {
    const once = maskLongDigits("to 233240000111 AKUA");
    expect(maskLongDigits(once)).toBe(once);
  });
});

describe("a masked text still reads the same", () => {
  const read = (text: string) => {
    const screened = screenSmsText(text);
    if (screened.kind !== "payment") throw new Error("expected a payment");
    return parseBankText(screened.text, { now: new Date("2026-11-12T10:00:00Z"), timeZone: "Africa/Accra", loose: false });
  };

  it("an Absa transfer names the person and keeps the masked number as the reference", () => {
    const [transfer] = read(SMS_FILTER_TEXTS.find((item) => item.label === "Absa transfer to MoMo")!.text);
    expect(transfer).toMatchObject({ source: "absa", direction: "out", amount: "100.00", counterparty: "AKUA SAMPLE", reference: "to ****0111", externalId: "17900000000001" });
  });

  it("a Hubtel app transfer names the sender without the number", () => {
    const [sent] = read(SMS_FILTER_TEXTS.find((item) => item.label === "Hubtel app transfer")!.text);
    expect(sent).toMatchObject({ source: "hubtel", direction: "in", amount: "80.00", counterparty: "KWAME EXAMPLE" });
  });
});
