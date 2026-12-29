import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { shownChoices } from "@/lib/bank/reason-choices";
import { NoticeCard, noticeReason, noticeQuestion, noticeSource, noticeStatus } from "@/app/chat/notice-card";
import { noticeOf } from "@/lib/bank/notices";

const AT = "2026-12-06T14:14:00.000Z";
const base = { createdAt: AT, text: "Logged GH₵45.00 to SHELL · Transport." };
const out = { source: "momo", direction: "out" as const, amount: "45.00", currency: "GHS", party: "Shell", at: AT };
const receipt = { transactionId: "t1", item: "Shell", amount: "45.00", currency: "GHS", category: "Transport", date: "2026-12-06" };
const render = (message: Parameters<typeof NoticeCard>[0]["message"], children?: string) => renderToStaticMarkup(createElement(NoticeCard, { message }, children));

describe("a payment notice in Chat", () => {
  it("shows a logged payment out with its source, time, payee, category and amount", () => {
    const html = render({ ...base, notice: out, receipts: [receipt] });
    expect(html).toContain("MoMo text");
    expect(html).toContain("2:14 PM");
    expect(html).toContain("Logged");
    expect(html).toContain("Shell");
    expect(html).toContain("Transport");
    expect(html).toMatch(/−GH₵\s?45\.00/);
    expect(html).not.toContain("What was it for?");
  });

  it("asks what money in was for, with the answers inside the notice", () => {
    const message = { ...base, text: "Logged GH₵120.00 from Kwame Asante. What was it for?", receipts: [{ ...receipt, item: "From Kwame Asante", amount: "120.00", category: "Money in" }],
      notice: { ...out, source: "absa", direction: "in" as const, amount: "120.00", party: "Kwame Asante" }, paymentNotice: { bankMessageId: "b1", requiresPurpose: true } };
    expect(noticeStatus(message)).toBe("needs-reason");
    const html = render(message, "ANSWERS");
    expect(html).toContain("Absa text");
    expect(html).toContain("Logged");
    expect(html).not.toContain("Needs a reason");
    expect(render({ ...message, receipts: undefined })).toContain("Needs a reason");
    expect(html).toContain("Kwame Asante");
    expect(html).toContain("Money in");
    expect(html).toMatch(/\+GH₵\s?120\.00/);
    expect(html.indexOf("What was it for?")).toBeLessThan(html.indexOf("ANSWERS"));
  });

  it("names both texts of a transfer and shows the route with a chevron and the fee", () => {
    const message = { ...base, moved: { amount: "500.00", currency: "GHS", from: { name: "Hubtel", source: "hubtel" }, to: { name: "MoMo", source: "momo" }, fee: "1.00" } };
    expect(noticeSource(message)).toBe("Hubtel and MoMo texts");
    const html = render(message);
    expect(html).toContain("Between your accounts");
    expect(html).toContain('aria-label="to"');
    expect(html).toContain("Fee · counts as spending");
  });

  it("marks a hold as pending and a removed payment as removed", () => {
    expect(noticeStatus({ ...base, notice: { ...out, hold: true } })).toBe("pending");
    expect(noticeStatus({ ...base, notice: out, receipts: [receipt], receiptsGone: true })).toBe("removed");
  });

  it("carries a repeat question over from Alfred's words", () => {
    expect(noticeQuestion({ ...base, text: "Logged GH₵25.00 to AKUA SAMPLE · Money out. Is this the same payment as the GH₵25.00 to AKUA SAMPLE at 9:02 am?" }))
      .toBe("Is this the same payment as the GH₵25.00 to AKUA SAMPLE at 9:02 am?");
    expect(noticeQuestion(base)).toBeNull();
  });
});

describe("what the server keeps for a notice", () => {
  it("keeps the source, direction, amount, a readable payee, the fee and a hold, and nothing of the text itself", () => {
    expect(noticeOf({ source: "momo", direction: "out", kind: "card_hold", amount: "45.00", currency: "GHS", fee: "0.50", counterparty: "SHELL  ACCRA", occurredAt: AT }))
      .toEqual({ source: "momo", direction: "out", amount: "45.00", currency: "GHS", party: "Shell Accra", at: AT, fee: "0.50", hold: true });
    expect(noticeOf({ direction: "in", amount: "5.00", currency: "GHS", fee: "0.00", counterparty: null, occurredAt: AT }))
      .toEqual({ source: "other", direction: "in", amount: "5.00", currency: "GHS", party: null, at: AT });
  });

  it("shows what every text card could be, with no tap needed, and the one it is now marked", () => {
    const logged = { ...base, notice: out, receipts: [receipt], paymentNotice: { bankMessageId: "b1", requiresPurpose: false } };
    expect(noticeReason(logged)).toEqual({ bankMessageId: "b1", direction: "out", current: "Transport" });
    expect(noticeReason({ ...base, notice: { ...out, pending: true }, paymentNotice: { bankMessageId: "b4", requiresPurpose: false } }))
      .toEqual({ bankMessageId: "b4", direction: "out", current: null });
    expect(noticeReason({ ...base, notice: { ...out, direction: "in" as const, pending: true }, paymentNotice: { bankMessageId: "b6", requiresPurpose: false } }))
      .toEqual({ bankMessageId: "b6", direction: "in", current: null });
    const html = renderToStaticMarkup(createElement(NoticeCard, { message: logged }));
    expect(html).not.toContain("<button");
  });

  it("leaves Between my accounts out once Alfred already knows it was, and shows nothing for a removed card or one asking its own question", () => {
    const between = noticeReason({ ...base, notice: { ...out, between: true }, paymentNotice: { bankMessageId: "b2", requiresPurpose: false } });
    expect(between).toEqual({ bankMessageId: "b2", direction: "out", current: "Between my accounts" });
    expect(shownChoices("out", between!.current)).not.toContain("Between my accounts");
    expect(shownChoices("out", null)).toContain("Between my accounts");
    expect(shownChoices("in", null)).toContain("Between my accounts");
    expect(noticeReason({ ...base, notice: out, paymentNotice: { bankMessageId: "b3", requiresPurpose: true } })).toBeNull();
    expect(noticeReason({ ...base, notice: out, receipts: [receipt], receiptsGone: true, paymentNotice: { bankMessageId: "b5", requiresPurpose: false } })).toBeNull();
  });
});
