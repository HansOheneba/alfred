import { describe, expect, it } from "vitest";

import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_PROJECT_REF } from "@/lib/config";
import { linkPayload, readLinkPayload, shortcutLinkUrl, stagingPass } from "@/lib/bank/shortcut-link";

const KEY = "alf_AbC-dEf_0123456789abcdefghijKLMN";
const PASS = "Zq3t9VbN2mK7xYw4Lr8sPa6Hd1Fg5JcE";

describe("the link payload", () => {
  it.each([{ key: KEY }, { key: KEY, pass: PASS }])("reads back what it wrote: %o", (link) => {
    expect(readLinkPayload(linkPayload(link))).toEqual(link);
  });

  it("starts with the marker and leaves out a missing pass", () => {
    expect(linkPayload({ key: KEY })).toBe(`alfred-link:{"key":"${KEY}"}`);
    expect(linkPayload({ key: KEY, pass: "" })).toBe(`alfred-link:{"key":"${KEY}"}`);
  });

  it.each([
    "Payment received for GHS 1.00 from Alfred Test.",
    "alfred-link:not json",
    `alfred-link:{"key":"alf_short"}`,
    `alfred-link:{"pass":"${PASS}"}`,
    `ALFRED-LINK:{"key":"${KEY}"}x`,
  ])("is null for anything that isn't a link: %s", (input) => {
    expect(readLinkPayload(input)).toBeNull();
  });
});

describe("the Link to my account address", () => {
  it("runs Send to Alfred with the payload as text, every part encoded", () => {
    const url = shortcutLinkUrl({ key: KEY, pass: PASS });
    expect(url.startsWith("shortcuts://run-shortcut?name=Send%20to%20Alfred&input=text&text=alfred-link%3A%7B%22key%22%3A%22")).toBe(true);
    expect(url).not.toMatch(/[{}"\s]/);
    const params = new URL(url).searchParams;
    expect(params.get("name")).toBe("Send to Alfred");
    expect(params.get("input")).toBe("text");
    expect(readLinkPayload(params.get("text") ?? "")).toEqual({ key: KEY, pass: PASS });
  });
});

describe("the staging pass", () => {
  const env = { VERCEL_ENV: "preview", VERCEL_AUTOMATION_BYPASS_SECRET: PASS };

  it("goes in the link on staging", () => {
    expect(stagingPass(env, ALFRED_STAGING_PROJECT_REF)).toBe(PASS);
  });

  it("never goes in on the live database or a production deploy", () => {
    expect(stagingPass(env, ALFRED_SUPABASE_PROJECT_REF)).toBeUndefined();
    expect(stagingPass({ ...env, VERCEL_ENV: "production" }, ALFRED_STAGING_PROJECT_REF)).toBeUndefined();
  });

  it("is left out when Vercel doesn't expose one, or it isn't safe to put in an address", () => {
    expect(stagingPass({ VERCEL_ENV: "preview" }, ALFRED_STAGING_PROJECT_REF)).toBeUndefined();
    expect(stagingPass({ VERCEL_ENV: "preview", ALFRED_STAGING_PASS: PASS }, ALFRED_STAGING_PROJECT_REF)).toBe(PASS);
    expect(stagingPass({ ...env, VERCEL_AUTOMATION_BYPASS_SECRET: "a&b=c d/e?f" }, ALFRED_STAGING_PROJECT_REF)).toBeUndefined();
  });
});
