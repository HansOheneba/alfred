import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { screenSmsText, shortcutFilter } from "@/lib/bank/sms-filter";
import { SMS_FILTER_TEXTS } from "./fixtures/sms-filter-texts";

type Filter = ReturnType<typeof shortcutFilter>;
const committed = JSON.parse(readFileSync("shortcuts/sms-filter.json", "utf8")) as Filter;

/** The Shortcut's steps, in order, on the patterns it was built with. */
function onThePhone(filter: Filter, text: string): { send: "ping" } | { send: "text"; text: string } | { send: "nothing" } {
  if (!text) return { send: "ping" };
  if (new RegExp(filter.credential, "i").test(text)) return { send: "nothing" };
  if (!new RegExp(filter.payment, "i").test(text)) return { send: "nothing" };
  return { send: "text", text: text.replace(new RegExp(filter.mask.pattern, "gi"), filter.mask.replacement) };
}

function built(host?: string): { WFWorkflowActions: { WFWorkflowActionIdentifier: string; WFWorkflowActionParameters: Record<string, unknown> }[]; WFWorkflowImportQuestions: { ActionIndex: number; Text: string }[] } {
  const out = join(mkdtempSync(join(tmpdir(), "alfred-shortcut-")), "send-to-alfred.unsigned.shortcut");
  execFileSync("python3", ["shortcuts/build-send-to-alfred.py", "--out", out, ...(host ? ["--host", host] : [])]);
  return JSON.parse(execFileSync("python3", ["-c", "import json, plistlib, sys; print(json.dumps(plistlib.load(open(sys.argv[1], 'rb'))))", out], { encoding: "utf8" }));
}

describe("the Shortcut's filter", () => {
  it("is generated from the server's table (run npm run shortcut:filter after changing it)", () => {
    expect(committed).toEqual(shortcutFilter());
  });

  it.each(SMS_FILTER_TEXTS)("$label leaves the phone only when it is a payment", ({ text, phrase }) => {
    const sent = onThePhone(committed, text);
    if (!phrase) return expect(sent).toEqual({ send: "nothing" });
    // What the phone sends is exactly what the server keeps.
    const kept = screenSmsText(text);
    expect(kept.kind).toBe("payment");
    expect(sent).toEqual({ send: "text", text: kept.kind === "payment" ? kept.text : "" });
  });

  it("sends the empty ping when the automation gives it nothing", () => {
    expect(onThePhone(committed, "")).toEqual({ send: "ping" });
  });

  // iOS Shortcuts runs these patterns with ICU (NSRegularExpression), as macOS does.
  it.runIf(process.platform === "darwin")("behaves the same in the ICU engine the phone uses", () => {
    const script = `ObjC.import("Foundation");
      function run(argv) {
        const input = JSON.parse(argv[0]);
        const compile = (pattern) => $.NSRegularExpression.regularExpressionWithPatternOptionsError(pattern, 1, null);
        const credential = compile(input.filter.credential), payment = compile(input.filter.payment), mask = compile(input.filter.mask.pattern);
        const hits = (regex, text) => regex.numberOfMatchesInStringOptionsRange(text, 0, $.NSMakeRange(0, text.length)) > 0;
        return JSON.stringify(input.texts.map((text) => {
          if (hits(credential, text) || !hits(payment, text)) return { send: "nothing" };
          return { send: "text", text: mask.stringByReplacingMatchesInStringOptionsRangeWithTemplate(text, 0, $.NSMakeRange(0, text.length), input.filter.mask.replacement).js };
        }));
      }`;
    const texts = SMS_FILTER_TEXTS.map((item) => item.text);
    const icu = JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script, JSON.stringify({ filter: committed, texts })], { encoding: "utf8" }));
    expect(icu).toEqual(texts.map((text) => onThePhone(committed, text)));
  });
});

describe("the built Shortcut", () => {
  it("runs the committed patterns and posts JSON to staging by default", () => {
    const shortcut = built();
    const params = shortcut.WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    expect(params.filter((item) => "WFMatchTextPattern" in item).map((item) => item.WFMatchTextPattern)).toEqual([committed.credential, committed.payment]);
    expect(params.find((item) => "WFReplaceTextFind" in item)).toMatchObject({ WFReplaceTextFind: committed.mask.pattern, WFReplaceTextReplace: committed.mask.replacement, WFReplaceTextRegularExpression: true });
    const posts = params.filter((item) => "WFURL" in item);
    expect(posts.map((item) => item.WFURL)).toEqual(["https://alfred-staging.designtechie.com/api/ingest/sms", "https://alfred-staging.designtechie.com/api/ingest/sms"]);
    expect(posts[0]).toMatchObject({ WFHTTPBodyType: "JSON" });
    expect(JSON.stringify(posts[0].WFJSONValues)).toContain('"text"');
    expect(JSON.stringify(posts[0].WFJSONValues)).toContain('"receivedAt"');
    expect(posts[1]).not.toHaveProperty("WFHTTPBodyType");
  });

  it("asks for the key and the staging pass on import and bakes in neither", () => {
    const shortcut = built();
    expect(shortcut.WFWorkflowImportQuestions.map((item) => item.ActionIndex)).toEqual([0, 1]);
    const raw = JSON.stringify(shortcut);
    expect(raw).toContain("x-vercel-protection-bypass");
    expect(raw).not.toMatch(/alf_[A-Za-z0-9_-]{4,}/);
  });

  it("points at another host when asked", () => {
    const posts = built("https://app.alfred.designtechie.com").WFWorkflowActions.filter((item) => "WFURL" in item.WFWorkflowActionParameters);
    expect(posts.every((item) => item.WFWorkflowActionParameters.WFURL === "https://app.alfred.designtechie.com/api/ingest/sms")).toBe(true);
  });
});
