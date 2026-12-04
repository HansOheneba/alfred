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

function built(host?: string): { WFWorkflowActions: Action[]; WFWorkflowImportQuestions: unknown[] } {
  const out = join(mkdtempSync(join(tmpdir(), "alfred-shortcut-")), "Send to Alfred.unsigned.shortcut");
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

type Action = { WFWorkflowActionIdentifier: string; WFWorkflowActionParameters: Record<string, unknown> };
const LINK_FILE = "Alfred/link.json";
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
      // A link from Alfred: read it, check the key, ask before switching accounts, save it, tell Alfred, go back to Alfred.
      "text.match", "text.replace", "detect.dictionary", "getvalueforkey", "getvalueforkey", "text.match", "exit",
      "documentpicker.open", "detect.dictionary", "getvalueforkey", "alert",
      "documentpicker.save", "downloadurl", "openurl", "openurl", "exit",
      // A message: the saved key, or stop.
      "documentpicker.open", "detect.dictionary", "getvalueforkey", "getvalueforkey", "exit",
      "text.match", "exit", "text.match", "exit", "text.replace", "format.date", "downloadurl",
      "downloadurl",
    ]);
  });

  it("saves the link to the Shortcuts folder without asking, and reads it from there", () => {
    const params = built().WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    const save = params.find((item) => "WFFileDestinationPath" in item)!;
    expect(plain(save.WFFileDestinationPath)).toBe(LINK_FILE);
    expect(save).toMatchObject({ WFAskWhereToSave: false, WFSaveFileOverwrite: true });
    const opens = params.filter((item) => "WFGetFilePath" in item);
    expect(opens).toHaveLength(2);
    for (const open of opens) {
      expect(plain(open.WFGetFilePath)).toBe(LINK_FILE);
      expect(open).toMatchObject({ WFFileErrorIfNotFound: false, WFShowFilePicker: false });
    }
    expect(params.filter((item) => "WFDictionaryKey" in item).map((item) => item.WFDictionaryKey)).toEqual(["key", "pass", "key", "key", "pass"]);
  });

  it("asks before a different key replaces the saved one, and only then", () => {
    const actions = built().WFWorkflowActions;
    const at = (name: string, from = 0) => actions.findIndex((item, index) => index >= from && id(item) === name);
    const open = at("documentpicker.open");
    const saved = at("getvalueforkey", open);
    const alert = at("alert");
    const save = at("documentpicker.save");
    expect(open).toBeLessThan(save);
    expect(alert).toBeLessThan(save);
    const uuid = (index: number) => actions[index].WFWorkflowActionParameters.UUID;
    const savedKey = { OutputName: "Dictionary Value", OutputUUID: uuid(saved), Type: "ActionOutput" };
    const newKey = actions[at("getvalueforkey")].WFWorkflowActionParameters.UUID;
    // The alert sits inside two Ifs: a saved key exists, and it is not the new key.
    const [hasSaved, differs, endDiffers, endHasSaved] = [alert - 2, alert - 1, alert + 1, alert + 2].map((index) => actions[index]);
    expect(hasSaved.WFWorkflowActionParameters).toMatchObject({ WFControlFlowMode: 0, WFCondition: 100, WFInput: { Variable: { Value: savedKey } } });
    expect(differs.WFWorkflowActionParameters).toMatchObject({ WFControlFlowMode: 0, WFCondition: 5, WFInput: { Variable: { Value: savedKey } } });
    const compared = differs.WFWorkflowActionParameters.WFConditionalActionString as { Value: { string: string; attachmentsByRange: Record<string, unknown> } };
    expect(compared.Value.string).toBe("\ufffc");
    expect(Object.values(compared.Value.attachmentsByRange)).toEqual([{ OutputName: "Dictionary Value", OutputUUID: newKey, Type: "ActionOutput" }]);
    expect(endDiffers.WFWorkflowActionParameters).toMatchObject({ WFControlFlowMode: 2, GroupingIdentifier: differs.WFWorkflowActionParameters.GroupingIdentifier });
    expect(endHasSaved.WFWorkflowActionParameters).toMatchObject({ WFControlFlowMode: 2, GroupingIdentifier: hasSaved.WFWorkflowActionParameters.GroupingIdentifier });
    // Cancel stops the shortcut, so nothing is saved or sent.
    expect(actions[alert].WFWorkflowActionParameters).toMatchObject({
      WFAlertActionTitle: "Switch Alfred account?",
      WFAlertActionMessage: "Payment texts from this iPhone will go to a different Alfred account.",
      WFAlertActionCancelButtonShown: true,
      WFAlertActionOKButtonTitle: "Switch",
      WFAlertActionCancelButtonTitle: "Cancel",
    });
  });

  it("only treats input starting with the link marker as a link", () => {
    const first = built().WFWorkflowActions[1].WFWorkflowActionParameters;
    expect(first).toMatchObject({ WFMatchTextPattern: "^alfred-link:", WFMatchTextCaseSensitive: true });
  });

  it("runs the committed patterns and posts JSON to staging by default", () => {
    const params = built().WFWorkflowActions.map((item) => item.WFWorkflowActionParameters);
    expect(params.filter((item) => "WFMatchTextPattern" in item).map((item) => item.WFMatchTextPattern)).toEqual(["^alfred-link:", "^alf_[A-Za-z0-9_-]{20,64}$", committed.credential, committed.payment]);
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

  it("opens Alfred again after linking, with the staging pass in the address only when there is one", () => {
    const [withPass, without] = built().WFWorkflowActions.filter((item) => id(item) === "openurl").map((item) => item.WFWorkflowActionParameters.WFInput as { Value: { string: string; attachmentsByRange: Record<string, unknown> } });
    expect(withPass.Value.string).toBe("https://alfred-staging.designtechie.com/onboarding/texts?linked=1&x-vercel-protection-bypass=\ufffc&x-vercel-set-bypass-cookie=true");
    expect(Object.keys(withPass.Value.attachmentsByRange)).toHaveLength(1);
    expect(without.Value.string).toBe("https://alfred-staging.designtechie.com/onboarding/texts?linked=1");
  });

  it("points at another host when asked", () => {
    const actions = built("https://app.alfred.designtechie.com/").WFWorkflowActions;
    const posts = actions.filter((item) => "WFURL" in item.WFWorkflowActionParameters);
    expect(posts.every((item) => item.WFWorkflowActionParameters.WFURL === "https://app.alfred.designtechie.com/api/ingest/sms")).toBe(true);
    expect(JSON.stringify(actions)).not.toContain("alfred-staging");
  });
});
