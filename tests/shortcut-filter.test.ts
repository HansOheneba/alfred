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
  // An empty Text still "has any value" in Shortcuts, so the shortcut looks for a character.
  if (!/\S/.test(text)) return { send: "ping" };
  if (new RegExp(filter.credential, "i").test(text)) return { send: "nothing" };
  if (!new RegExp(filter.payment, "i").test(text)) return { send: "nothing" };
  return { send: "text", text: text.replace(new RegExp(filter.mask.pattern, "gi"), filter.mask.replacement) };
}

function built(host?: string, savedLink?: string): { WFWorkflowActions: Action[]; WFWorkflowImportQuestions: unknown[] } {
  const out = join(mkdtempSync(join(tmpdir(), "alfred-shortcut-")), "Send to Alfred.unsigned.shortcut");
  execFileSync("python3", ["shortcuts/build-send-to-alfred.py", "--out", out, ...(host ? ["--host", host] : []), ...(savedLink ? ["--saved-link", savedLink] : [])]);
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
    expect(onThePhone(committed, " \n")).toEqual({ send: "ping" });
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

type Action = { WFWorkflowActionIdentifier: string; WFWorkflowActionParameters: Record<string, unknown> };
const id = (item: Action) => item.WFWorkflowActionIdentifier.replace("is.workflow.actions.", "");
const plain = (field: unknown) => (field as { Value: { string: string } }).Value.string;
const headers = (post: Record<string, unknown>) => JSON.stringify(post.WFHTTPHeaders);

describe("the built Shortcut", () => {
  it("asks one thing on import, to paste what Alfred copied, into its first action, and bakes in no key", () => {
    const shortcut = built();
    expect(shortcut.WFWorkflowImportQuestions).toEqual([{ ActionIndex: 0, Category: "Parameter", DefaultValue: "", ParameterKey: "WFTextActionText", Text: "Paste your Alfred key" }]);
    expect(id(shortcut.WFWorkflowActions[0])).toBe("gettext");
    expect(JSON.stringify(shortcut)).not.toMatch(/alf_[A-Za-z0-9]/);
  });

  it("never reads or saves a file, so it works with iCloud Drive off", () => {
    const ids = built().WFWorkflowActions.map(id);
    expect(ids.filter((name) => name.startsWith("documentpicker") || name.includes("file"))).toEqual([]);
  });

  it("reads the key from the paste, with the marker taken off", () => {
    const actions = built().WFWorkflowActions;
    expect(actions.slice(0, 8).map(id)).toEqual(["gettext", "gettext", "text.replace", "detect.dictionary", "getvalueforkey", "getvalueforkey", "getvalueforkey", "text.match"]);
    expect(actions.slice(4, 7).map((item) => item.WFWorkflowActionParameters.WFDictionaryKey)).toEqual(["key", "pass", "account"]);
    expect(actions[2].WFWorkflowActionParameters).toMatchObject({ WFReplaceTextFind: "^\\s*alfred-link:", WFReplaceTextReplace: "", WFReplaceTextRegularExpression: true });
    expect(JSON.stringify(actions[2].WFWorkflowActionParameters.WFInput)).toContain(actions[0].WFWorkflowActionParameters.UUID as string);
  });

  it("with nothing pasted, tells Link to my account to add it again, and a message stops quietly", () => {
    const actions = built().WFWorkflowActions;
    const notPasted = actions.findIndex((item) => item.WFWorkflowActionParameters.WFAlertActionTitle === "Not linked yet");
    expect(actions[notPasted].WFWorkflowActionParameters.WFAlertActionMessage).toBe("Add Send to Alfred again from Alfred, and paste when it asks.");
    expect(actions[notPasted - 2].WFWorkflowActionParameters).toMatchObject({ WFMatchTextPattern: "^alfred-link", WFMatchTextCaseSensitive: true });
    expect(actions.slice(notPasted + 1, notPasted + 4).map(id)).toEqual(["conditional", "exit", "conditional"]);
    expect(actions.slice(0, notPasted).some((item) => "WFURL" in item.WFWorkflowActionParameters)).toBe(false);
  });

  it("builds the paste in, with nothing asked, only for the check on a Mac", () => {
    const paste = 'alfred-link:{"key":"alf_AbC-dEf_0123456789abcdefghijKLMN","account":"0123456789abcdef"}';
    const shortcut = built(undefined, paste);
    expect(shortcut.WFWorkflowImportQuestions).toEqual([]);
    expect(plain(shortcut.WFWorkflowActions[0].WFWorkflowActionParameters.WFTextActionText)).toBe(paste);
  });

  it("runs the committed patterns and posts JSON to staging by default", () => {
    const params = built().WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    expect(params.filter((item) => "WFMatchTextPattern" in item).map((item) => item.WFMatchTextPattern)).toEqual(["^alf_[A-Za-z0-9_-]{20,64}$", "^alfred-link", "^alfred-link", "\\blinked\\b", "\\S", committed.credential, committed.payment]);
    expect(params.find((item) => item.WFReplaceTextFind === committed.mask.pattern)).toMatchObject({ WFReplaceTextReplace: committed.mask.replacement, WFReplaceTextRegularExpression: true });
    const [link, skippedCode, skippedOther, text, ping] = params.filter((item) => "WFURL" in item);
    for (const post of [link, skippedCode, skippedOther, text, ping]) expect(post.WFURL).toBe("https://alfred-staging.designtechie.com/api/ingest/sms");
    // A text kept on the phone: only why goes to Alfred, never the text.
    expect(headers(skippedCode)).toMatch(/x-alfred-skipped.*"string":"credential"/);
    expect(headers(skippedOther)).toMatch(/x-alfred-skipped.*"string":"not_payment"/);
    for (const skipped of [skippedCode, skippedOther]) {
      expect(skipped).not.toHaveProperty("WFHTTPBodyType");
      expect(skipped).not.toHaveProperty("WFJSONValues");
    }
    expect(headers(link)).toContain("x-alfred-link");
    expect(link).not.toHaveProperty("WFHTTPBodyType");
    expect(text).toMatchObject({ WFHTTPBodyType: "JSON" });
    expect(JSON.stringify(text.WFJSONValues)).toContain('"text"');
    expect(JSON.stringify(text.WFJSONValues)).toContain('"receivedAt"');
    expect(headers(text)).not.toContain("x-alfred-link");
    expect(ping).not.toHaveProperty("WFHTTPBodyType");
    expect(headers(ping)).not.toContain("x-alfred-link");
  });

  it("says whose phone it is and which shortcut it is on every request, so an old key can still be put down to someone", () => {
    const actions = built().WFWorkflowActions;
    const accountId = actions.find((item) => item.WFWorkflowActionParameters.WFDictionaryKey === "account")!.WFWorkflowActionParameters.UUID as string;
    const posts = actions.map((item) => item.WFWorkflowActionParameters).filter((item) => "WFURL" in item);
    expect(posts).toHaveLength(5);
    for (const post of posts) {
      expect(headers(post)).toContain("x-alfred-account");
      expect(headers(post)).toContain(accountId);
      expect(headers(post)).toMatch(/x-alfred-shortcut.*"string":"3"/);
    }
  });

  it("sends the empty ping when the input has no character, since an empty Text still has a value", () => {
    const actions = built().WFWorkflowActions;
    const hasText = actions.findIndex((item) => item.WFWorkflowActionParameters.WFMatchTextPattern === "\\S");
    expect(actions[hasText + 1].WFWorkflowActionParameters).toMatchObject({
      WFControlFlowMode: 0,
      WFCondition: 100,
      WFInput: { Variable: { Value: { OutputName: "Matches", OutputUUID: actions[hasText].WFWorkflowActionParameters.UUID } } },
    });
  });

  it("says whether linking worked, from Alfred's answer, so they know to go back", () => {
    const actions = built().WFWorkflowActions;
    const params = (index: number) => actions[index].WFWorkflowActionParameters;
    const post = actions.findIndex((item) => item.WFWorkflowActionParameters.WFURL !== undefined);
    expect(params(post + 1)).toMatchObject({ WFMatchTextPattern: "\\blinked\\b", WFMatchTextCaseSensitive: true });
    expect(JSON.stringify(params(post + 1).text)).toContain(`"OutputName":"Contents of URL","OutputUUID":"${params(post).UUID}"`);
    expect(params(post + 2)).toMatchObject({ WFControlFlowMode: 0, WFCondition: 100, WFInput: { Variable: { Value: { OutputName: "Matches", OutputUUID: params(post + 1).UUID } } } });
    expect(params(post + 3)).toMatchObject({ WFAlertActionTitle: "Linked to Alfred", WFAlertActionMessage: "Go back to Alfred to finish.", WFAlertActionCancelButtonShown: false });
    expect(params(post + 4)).toMatchObject({ WFControlFlowMode: 1 });
    expect(params(post + 5)).toMatchObject({ WFAlertActionTitle: "Couldn’t link", WFAlertActionMessage: "Go back to Alfred and try again.", WFAlertActionCancelButtonShown: false });
    expect(params(post + 6)).toMatchObject({ WFControlFlowMode: 2, GroupingIdentifier: params(post + 2).GroupingIdentifier });
  });

  it("never opens Alfred itself after linking: Shortcuts goes back to the page that ran it", () => {
    expect(built().WFWorkflowActions.filter((item) => id(item) === "openurl")).toEqual([]);
  });

  it("points at another host when asked", () => {
    const actions = built("https://app.alfred.designtechie.com/").WFWorkflowActions;
    const posts = actions.filter((item) => "WFURL" in item.WFWorkflowActionParameters);
    expect(posts.every((item) => item.WFWorkflowActionParameters.WFURL === "https://app.alfred.designtechie.com/api/ingest/sms")).toBe(true);
    expect(JSON.stringify(actions)).not.toContain("alfred-staging");
  });
});

