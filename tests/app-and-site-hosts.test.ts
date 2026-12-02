import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { APP_URL, DASHBOARD_URL, SITE_URL } from "@/lib/config";
import { authCookieDomain } from "@/lib/web/cookie-domain";
import { proxy } from "@/proxy";

const SITE = "alfred.designtechie.com";
const APP = "app.alfred.designtechie.com";
const SESSION = "sb-abc-auth-token";
const visit = (path: string, host: string, { method = "GET", cookie }: { method?: string; cookie?: string } = {}) =>
  proxy(new NextRequest(`https://${host}${path}`, { method, headers: { host, ...(cookie ? { cookie } : {}) } }));

describe("the website and the app on their own addresses", () => {
  it("puts the app on app.alfred and the website on alfred", () => {
    expect(APP_URL).toBe(`https://${APP}`);
    expect(SITE_URL).toBe(`https://${SITE}`);
    expect(DASHBOARD_URL).toBe(APP_URL);
  });

  it("shows the beta page at the website's address", async () => {
    const response = await visit("/", SITE);
    expect(response.headers.get("x-middleware-rewrite")).toBe(`https://${SITE}/beta`);
    expect(response.headers.get("location")).toBeNull();
    for (const path of ["/privacy", "/terms"]) expect((await visit(path, SITE)).headers.get("location")).toBeNull();
    expect((await visit("/beta?ref=x", SITE)).headers.get("location")).toBe(`https://${SITE}/?ref=x`);
  });

  it("sends app pages on the website's address to the same page on the app", async () => {
    for (const path of ["/chat?payment=abc", "/settings", "/onboarding", "/login"]) {
      const response = await visit(path, SITE);
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(`https://${APP}${path}`);
    }
  });

  it("keeps /api and form posts answering on the website's address", async () => {
    for (const path of ["/api/chat", "/api/waitlist", "/api/collector/health"]) expect((await visit(path, SITE)).headers.get("location")).toBeNull();
    expect((await visit("/settings", SITE, { method: "POST" })).headers.get("location")).toBeNull();
  });

  it("shows someone signed in the website too, and shares their sign-in with the app", async () => {
    const response = await visit("/", SITE, { cookie: `${SESSION}=base64-token; other=1` });
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(`https://${SITE}/beta/member`);
    const set = response.headers.getSetCookie();
    expect(set).toContain(`${SESSION}=; Path=/; Max-Age=0; SameSite=Lax; Secure`);
    expect(set).toContain(`${SESSION}=base64-token; Domain=.${SITE}; Path=/; Max-Age=34560000; SameSite=Lax; Secure`);
    expect(set.some((line) => line.startsWith("other="))).toBe(false);
    expect((await visit("/beta/member", SITE)).headers.get("location")).toBe(`https://${SITE}/`);
    expect((await visit("/beta/member", APP)).headers.get("location")).toBe(`https://${SITE}/`);
  });

  it("takes someone signed in to the app from any app page, still signed in", async () => {
    const response = await visit("/chat", SITE, { cookie: `${SESSION}=base64-token` });
    expect(response.headers.get("location")).toBe(`https://${APP}/chat`);
    expect(response.headers.getSetCookie()).toContain(`${SESSION}=base64-token; Domain=.${SITE}; Path=/; Max-Age=34560000; SameSite=Lax; Secure`);
  });

  it("sends /beta on the app to the website and leaves app pages alone", async () => {
    expect((await visit("/beta", APP)).headers.get("location")).toBe(`https://${SITE}/`);
    expect((await visit("/chat", APP)).headers.get("location")).toBeNull();
    expect((await visit("/", APP)).headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("sends the old address straight to the app", async () => {
    expect((await visit("/chat", "alfred.hansopoku.com")).headers.get("location")).toBe(`https://${APP}/chat`);
  });

  it("shares sign-in cookies between the two addresses only", () => {
    expect(authCookieDomain(SITE)).toBe(`.${SITE}`);
    expect(authCookieDomain(`${APP}:443`)).toBe(`.${SITE}`);
    for (const host of ["localhost:3124", "alfred-9qcb.vercel.app", "evilalfred.designtechie.com", "designtechie.com"]) expect(authCookieDomain(host)).toBeUndefined();
  });

  it("checks both addresses after each deploy", () => {
    const workflow = readFileSync(".github/workflows/deploy-collaborator-merges.yml", "utf8");
    expect(workflow).toContain(`SITE: https://${APP}`);
    expect(workflow).toContain(`WEBSITE: https://${SITE}`);
  });
});
