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

function built(host?: string, linkFile?: string): { WFWorkflowActions: Action[]; WFWorkflowImportQuestions: unknown[] } {
  const out = join(mkdtempSync(join(tmpdir(), "alfred-shortcut-")), "Send to Alfred.unsigned.shortcut");
  execFileSync("python3", ["shortcuts/build-send-to-alfred.py", "--out", out, ...(host ? ["--host", host] : []), ...(linkFile ? ["--link-file", linkFile] : [])]);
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
const LINK_FILE = "alfred-link.json";
const id = (item: Action) => item.WFWorkflowActionIdentifier.replace("is.workflow.actions.", "");
const plain = (field: unknown) => (field as { Value: { string: string } }).Value.string;
const headers = (post: Record<string, unknown>) => JSON.stringify(post.WFHTTPHeaders);

describe("the built Shortcut", () => {
  it("asks nothing on import and bakes in no key", () => {
    const shortcut = built();
    expect(shortcut.WFWorkflowImportQuestions).toEqual([]);
    const raw = JSON.stringify(shortcut);
    expect(raw).toContain("x-vercel-protection-bypass");
    expect(raw).not.toMatch(/alf_[A-Za-z0-9_-]{4,}/);
  });

  it("links first, then reads the saved key, then filters and posts", () => {
    expect(built().WFWorkflowActions.map(id).filter((name) => name !== "conditional")).toEqual([
      "gettext",
      // A link from Alfred: read it, check the key, save it aside (which makes the Shortcuts folder), ask before switching
      // accounts, save it, tell Alfred, say whether it worked.
      "text.match", "text.replace", "detect.dictionary", "getvalueforkey", "getvalueforkey", "getvalueforkey", "text.match", "exit",
      "documentpicker.save", "documentpicker.open", "detect.dictionary", "getvalueforkey", "getvalueforkey", "gettext", "text.match", "alert",
      "documentpicker.save", "downloadurl", "text.match", "alert", "alert", "exit",
      // A message: the saved key, or stop.
      "documentpicker.open", "detect.dictionary", "getvalueforkey", "getvalueforkey", "exit",
      // A message with text: drop codes and non-payments, mask, post. No text: the empty ping.
      "text.match", "text.match", "exit", "text.match", "exit", "text.replace", "format.date", "downloadurl",
      "downloadurl",
    ]);
  });

  it("saves the link to the Shortcuts folder without asking, and reads it from there", () => {
    const params = built().WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    const saves = params.filter((item) => "WFFileDestinationPath" in item);
    // The new link is saved beside the real one before anything is read, so an iPhone without a Shortcuts folder gets one.
    expect(saves.map((item) => plain(item.WFFileDestinationPath))).toEqual(["alfred-link-pending.json", LINK_FILE]);
    const firstSave = params.indexOf(saves[0]);
    expect(params.findIndex((item) => "WFGetFilePath" in item)).toBeGreaterThan(firstSave);
    for (const save of saves) expect(save).toMatchObject({ WFAskWhereToSave: false, WFSaveFileOverwrite: true });
    const opens = params.filter((item) => "WFGetFilePath" in item);
    expect(opens).toHaveLength(2);
    for (const open of opens) {
      expect(plain(open.WFGetFilePath)).toBe(LINK_FILE);
      expect(open).toMatchObject({ WFFileErrorIfNotFound: false, WFShowFilePicker: false });
    }
    expect(params.filter((item) => "WFDictionaryKey" in item).map((item) => item.WFDictionaryKey)).toEqual(["key", "pass", "account", "account", "key", "key", "pass"]);
  });

  it("asks before a link for someone else replaces the saved one, and only then", () => {
    const actions = built().WFWorkflowActions;
    const at = (name: string, from = 0) => actions.findIndex((item, index) => index >= from && id(item) === name);
    const params = (index: number) => actions[index].WFWorkflowActionParameters;
    const value = (index: number) => ({ OutputName: "Dictionary Value", OutputUUID: params(index).UUID, Type: "ActionOutput" });
    const newKey = at("getvalueforkey");
    const newAccount = newKey + 2;
    const open = at("documentpicker.open");
    const savedAccount = at("getvalueforkey", open);
    const savedKey = savedAccount + 1;
    expect([params(newAccount).WFDictionaryKey, params(savedAccount).WFDictionaryKey, params(savedKey).WFDictionaryKey]).toEqual(["account", "account", "key"]);

    // The four values go into one text, as variables in a text field: saved account|new account|saved key|new key.
    const joined = at("gettext", open);
    const both = params(joined).WFTextActionText as { Value: { string: string; attachmentsByRange: Record<string, unknown> }; WFSerializationType: string };
    expect(both.WFSerializationType).toBe("WFTextTokenString");
    expect(both.Value.string).toBe("\ufffc|\ufffc|\ufffc|\ufffc");
    expect(both.Value.attachmentsByRange).toEqual({ "{0, 1}": value(savedAccount), "{2, 1}": value(newAccount), "{4, 1}": value(savedKey), "{6, 1}": value(newKey) });

    // A fixed pattern decides, then a plain "has any value" If asks: no If compares two variables.
    const check = at("text.match", joined);
    expect(params(check)).toMatchObject({ WFMatchTextPattern: SWITCH, WFMatchTextCaseSensitive: true });
    expect(JSON.stringify(actions)).not.toContain("WFConditionalActionString");
    const alert = at("alert");
    expect(params(alert - 1)).toMatchObject({ WFControlFlowMode: 0, WFCondition: 100, WFInput: { Variable: { Value: { OutputName: "Matches", OutputUUID: params(check).UUID } } } });
    expect(params(alert + 1)).toMatchObject({ WFControlFlowMode: 2, GroupingIdentifier: params(alert - 1).GroupingIdentifier });
    expect(alert).toBeLessThan(at("documentpicker.save", alert));
    expect(plain(params(at("documentpicker.save", alert)).WFFileDestinationPath)).toBe(LINK_FILE);
    // Cancel stops the shortcut, so the saved link stays as it was and nothing is sent.
    expect(params(alert)).toMatchObject({
      WFAlertActionTitle: "Switch Alfred account?",
      WFAlertActionMessage: "Payment texts from this iPhone will go to a different Alfred account.",
      WFAlertActionCancelButtonShown: true,
      WFAlertActionOKButtonTitle: "Switch",
      WFAlertActionCancelButtonTitle: "Cancel",
    });
  });

  it("keeps the link somewhere else only when asked, for the check on a Mac", () => {
    const params = built(undefined, "alfred-test-link.json").WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    const paths = params.flatMap((item) => [item.WFGetFilePath, item.WFFileDestinationPath]).filter(Boolean).map(plain);
    expect(paths).toEqual(["alfred-test-link-pending.json", "alfred-test-link.json", "alfred-test-link.json", "alfred-test-link.json"]);
  });

  it("only treats input starting with the link marker as a link", () => {
    const first = built().WFWorkflowActions[1].WFWorkflowActionParameters;
    expect(first).toMatchObject({ WFMatchTextPattern: "^alfred-link:", WFMatchTextCaseSensitive: true });
  });

  it("runs the committed patterns and posts JSON to staging by default", () => {
    const params = built().WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    expect(params.filter((item) => "WFMatchTextPattern" in item).map((item) => item.WFMatchTextPattern)).toEqual(["^alfred-link:", "^alf_[A-Za-z0-9_-]{20,64}$", SWITCH, "\\blinked\\b", "\\S", committed.credential, committed.payment]);
    expect(params.find((item) => item.WFReplaceTextFind === committed.mask.pattern)).toMatchObject({ WFReplaceTextReplace: committed.mask.replacement, WFReplaceTextRegularExpression: true });
    const [link, text, ping] = params.filter((item) => "WFURL" in item);
    for (const post of [link, text, ping]) expect(post.WFURL).toBe("https://alfred-staging.designtechie.com/api/ingest/sms");
    expect(headers(link)).toContain("x-alfred-link");
    expect(link).not.toHaveProperty("WFHTTPBodyType");
    expect(text).toMatchObject({ WFHTTPBodyType: "JSON" });
    expect(JSON.stringify(text.WFJSONValues)).toContain('"text"');
    expect(JSON.stringify(text.WFJSONValues)).toContain('"receivedAt"');
    expect(headers(text)).not.toContain("x-alfred-link");
    expect(ping).not.toHaveProperty("WFHTTPBodyType");
    expect(headers(ping)).not.toContain("x-alfred-link");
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

const SWITCH = execFileSync("python3", ["-c", "import importlib.util as u; s = u.spec_from_file_location('b', 'shortcuts/build-send-to-alfred.py'); m = u.module_from_spec(s); s.loader.exec_module(m); print(m.SWITCH_PATTERN)"], { encoding: "utf8" }).trim();

describe("when relinking asks Switch Alfred account?", () => {
  const [me, you] = ["0123456789abcdef", "fedcba9876543210"];
  const [oldKey, newKey] = [`alf_${"a".repeat(32)}`, `alf_${"b".repeat(32)}`];
  // saved account, new account, saved key, new key → asks?
  const cases: [string, string, string, string, boolean, string][] = [
    ["", me, "", newKey, false, "first link, nothing saved"],
    [me, me, oldKey, newKey, false, "my own account again, with a new key"],
    [me, you, oldKey, newKey, true, "someone else's account"],
    [me, you, oldKey, oldKey, true, "someone else's account, even with the same key"],
    ["", me, oldKey, newKey, true, "a link saved before links carried an account, with a different key"],
    ["", me, newKey, newKey, false, "a link saved before links carried an account, with the same key"],
    [me, "", oldKey, newKey, true, "a new link without an account and a different key"],
  ];
  const joined = cases.map(([savedAccount, account, savedKey, key]) => `${savedAccount}|${account}|${savedKey}|${key}`);

  it.each(cases)("%s|%s|…: %s (%s)", (savedAccount, account, savedKey, key, asks) => {
    expect(new RegExp(SWITCH).test(`${savedAccount}|${account}|${savedKey}|${key}`)).toBe(asks);
  });

  it.runIf(process.platform === "darwin")("answers the same in the ICU engine the phone uses", () => {
    const script = `ObjC.import("Foundation");
      function run(argv) {
        const input = JSON.parse(argv[0]);
        const regex = $.NSRegularExpression.regularExpressionWithPatternOptionsError(input.pattern, 0, null);
        return JSON.stringify(input.texts.map((text) => regex.numberOfMatchesInStringOptionsRange(text, 0, $.NSMakeRange(0, text.length)) > 0));
      }`;
    const icu = JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script, JSON.stringify({ pattern: SWITCH, texts: joined })], { encoding: "utf8" }));
    expect(icu).toEqual(cases.map((item) => item[4]));
  });
});
