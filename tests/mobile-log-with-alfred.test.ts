import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { screenSmsText, shortcutFilter } from "@/lib/bank/sms-filter";
import { SMS_FILTER_TEXTS } from "./fixtures/sms-filter-texts";

const MODULE = resolve("apps/mobile/modules/log-with-alfred");
const swift = process.platform === "darwin" && spawnSync("xcrun", ["--find", "swiftc"]).status === 0;

describe("Log with Alfred's filter", () => {
  it("is the server's own table (after changing it: npx vitest run tests/mobile-log-with-alfred.test.ts -u)", async () => {
    const { credential, payment, mask } = shortcutFilter();
    const raw = (value: string) => `#"${value}"#`;
    expect([credential, payment, mask.pattern, mask.replacement].some((value) => value.includes('"#'))).toBe(false);
    await expect(`// Generated from lib/bank/sms-filter.ts by tests/mobile-log-with-alfred.test.ts. Do not edit.
enum PaymentFilterPatterns {
  static let credential = ${raw(credential)}
  static let payment = ${raw(payment)}
  static let maskPattern = ${raw(mask.pattern)}
  static let maskReplacement = ${raw(mask.replacement)}
}
`).toMatchFileSnapshot(join(MODULE, "ios/PaymentFilterPatterns.swift"));
  });
});

describe("Log with Alfred's words", () => {
  // Apple turned away build 14.1 after the upload (error 90626) because the description said "iPhone".
  it("never name Apple or its products", () => {
    const words = readFileSync(join(MODULE, "ios/LogWithAlfredIntent.swift"), "utf8").match(/"[^"]*"/g) ?? [];
    expect(words).toContain('"Log with Alfred"');
    expect(words.filter((text) => /apple|iphone|ipad|\bios\b|siri/i.test(text))).toEqual([]);
  });
});

describe.runIf(swift)("Log with Alfred in Swift", () => {
  const out = mkdtempSync(join(tmpdir(), "log-with-alfred-"));
  const program = join(out, "checks");

  beforeAll(() => {
    const files = readdirSync(join(MODULE, "ios")).filter((name) => !name.startsWith("LogWithAlfred")).map((name) => join(MODULE, "ios", name));
    execFileSync("xcrun", ["swiftc", "-swift-version", "6", ...files, join(MODULE, "tests/main.swift"), "-o", program], { stdio: "pipe" });
  }, 180_000);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  const screen = (texts: string[]): { kind: string; reason?: string; text?: string }[] => JSON.parse(execFileSync(program, ["screen"], { input: JSON.stringify(texts), encoding: "utf8" }));

  it("treats every known text as the server does", () => {
    const screened = screen(SMS_FILTER_TEXTS.map((item) => item.text));
    SMS_FILTER_TEXTS.forEach(({ label, text }, index) => {
      const server = screenSmsText(text);
      const expected = server.kind === "payment" ? { kind: "payment", text: server.text } : { kind: "skipped", reason: server.reason === "credential" ? "credential" : "not_payment" };
      expect(screened[index], label).toEqual(expected);
    });
  });

  it("holds back a code that touches another alphabet, an emoji or a hidden character", () => {
    const paid = "Payment made for GHS 25.00 to CHOP BAR. ";
    const codes = ["您的OTP是482913", "PIN\u200b 0099", "OTPé 0099", "PIN\ufe0f 0099", "éOTP 0099", "your\ufeffcode 0099"];
    for (const code of codes) expect(screenSmsText(paid + code), code).toMatchObject({ reason: "credential" });
    expect(screen(codes.map((code) => paid + code))).toEqual(codes.map(() => ({ kind: "skipped", reason: "credential" })));
  });

  it("reads odd characters as the server does, so it never sends what the server would drop or cuts fewer numbers", () => {
    const texts = ["Payment made for GHS\u0085 25.00 to CHOP BAR.", "Payment made for GHS 25.00 to CHOP BAR 😀. Ref\u0665233240000999 Trans ID\u0085 17900000000099"];
    expect(screen(texts)).toEqual([{ kind: "skipped", reason: "not_payment" }, { kind: "payment", text: (screenSmsText(texts[1]) as { text: string }).text }]);
    expect(screenSmsText(texts[0]).kind).toBe("dropped");
  });

  it("takes the word Message, typed instead of picked, as no text", () => {
    expect(screen(["Message", " message\n", "Message: Payment made for GHS 25.00 to CHOP BAR."]).map(({ kind }) => kind)).toEqual(["empty", "empty", "payment"]);
  });

  it("knows an empty message, and leaves out one longer than Alfred reads", () => {
    expect(screen(["", " \n", `Payment made for GHS 25.00 to CHOP BAR. ${"a".repeat(4000)}`])).toEqual([{ kind: "empty" }, { kind: "empty" }, { kind: "skipped", reason: "not_payment" }]);
  });

  it("keeps, sends and forgets texts as promised", () => {
    const lines = execFileSync(program, { encoding: "utf8" }).trim().split("\n");
    expect(lines.length).toBeGreaterThan(15);
    expect(lines.filter((line) => !line.startsWith("ok "))).toEqual([]);
  });
});
