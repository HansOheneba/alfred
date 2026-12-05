import { describe, expect, it } from "vitest";

import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_PROJECT_REF } from "@/lib/config";
import { linkPayload, readLinkPayload, shortcutAccount, shortcutLinkUrl, stagingPass } from "@/lib/bank/shortcut-link";
import { comeBackTo } from "@/lib/onboarding/balance-texts";

const KEY = "alf_AbC-dEf_0123456789abcdefghijKLMN";
const PASS = "Zq3t9VbN2mK7xYw4Lr8sPa6Hd1Fg5JcE";
const OWNER = "5b0a7c1e-2f43-4d7a-9c10-0000000000b1";
const ACCOUNT = shortcutAccount(OWNER);

describe("the link payload", () => {
  it.each([{ key: KEY, account: ACCOUNT }, { key: KEY, pass: PASS, account: ACCOUNT }])("reads back what it wrote: %o", (link) => {
    expect(readLinkPayload(linkPayload(link))).toEqual(link);
  });

  it("starts with the marker and leaves out a missing pass", () => {
    expect(linkPayload({ key: KEY, account: ACCOUNT })).toBe(`alfred-link:{"key":"${KEY}","account":"${ACCOUNT}"}`);
    expect(linkPayload({ key: KEY, pass: "", account: ACCOUNT })).toBe(`alfred-link:{"key":"${KEY}","account":"${ACCOUNT}"}`);
  });

  it.each([
    "Payment received for GHS 1.00 from Alfred Test.",
    "alfred-link:not json",
    `alfred-link:{"key":"alf_short"}`,
    `alfred-link:{"pass":"${PASS}","account":"${ACCOUNT}"}`,
    `alfred-link:{"key":"${KEY}"}`,
    `alfred-link:{"key":"${KEY}","account":"${OWNER}"}`,
    `ALFRED-LINK:{"key":"${KEY}"}x`,
  ])("is null for anything that isn't a link: %s", (input) => {
    expect(readLinkPayload(input)).toBeNull();
  });
});

describe("the account a link is for", () => {
  it("is the same on every link one person makes, and differs between people", () => {
    expect(shortcutAccount(OWNER)).toBe(ACCOUNT);
    expect(shortcutAccount("5b0a7c1e-2f43-4d7a-9c10-0000000000b2")).not.toBe(ACCOUNT);
  });

  it("is 16 hex characters that give away neither the id nor the email", () => {
    expect(ACCOUNT).toMatch(/^[0-9a-f]{16}$/);
    expect(OWNER.replace(/-/g, "")).not.toContain(ACCOUNT);
    const url = shortcutLinkUrl({ key: KEY, account: ACCOUNT });
    expect(url).not.toContain(OWNER);
    expect(url).not.toMatch(/%40|@/);
  });
});

describe("the Link to my account address", () => {
  it("runs Send to Alfred with the payload as text, every part encoded", () => {
    const url = shortcutLinkUrl({ key: KEY, pass: PASS, account: ACCOUNT });
    expect(url.startsWith("shortcuts://x-callback-url/run-shortcut?name=Send%20to%20Alfred&input=text&text=alfred-link%3A%7B%22key%22%3A%22")).toBe(true);
    expect(url).not.toMatch(/[{}"\s]/);
    const params = new URL(url).searchParams;
    expect(params.get("name")).toBe("Send to Alfred");
    expect(params.get("input")).toBe("text");
    expect(readLinkPayload(params.get("text") ?? "")).toEqual({ key: KEY, pass: PASS, account: ACCOUNT });
  });

  it("comes back to the page that asked, whether the shortcut finished, was cancelled or failed", () => {
    const back = "https://alfred.example/chat";
    const params = new URL(comeBackTo(shortcutLinkUrl({ key: KEY, account: ACCOUNT }), back, false)).searchParams;
    expect([params.get("x-success"), params.get("x-cancel"), params.get("x-error")]).toEqual([back, back, back]);
    expect(readLinkPayload(params.get("text") ?? "")).toEqual({ key: KEY, account: ACCOUNT });
  });

  it("sends nobody back from Alfred on the Home Screen, where iOS would open the browser instead", () => {
    const link = shortcutLinkUrl({ key: KEY, account: ACCOUNT });
    expect(comeBackTo(link, "https://alfred.example/chat", true)).toBe(link);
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
