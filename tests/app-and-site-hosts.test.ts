import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { ADMIN_URL, APP_URL, DASHBOARD_URL, SITE_URL } from "@/lib/config";
import { isCrossSiteWrite } from "@/lib/web/cross-site";
import { teamBase } from "@/lib/web/team-paths";
import { authCookieDomain } from "@/lib/web/cookie-domain";
import { proxy } from "@/proxy";

const SITE = "alfred.designtechie.com";
const APP = "app.alfred.designtechie.com";
const ADMIN = "admin.alfred.designtechie.com";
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
    for (const path of ["/privacy", "/privacy/providers", "/terms", "/support", "/joined", "/joined/email"]) expect((await visit(path, SITE)).headers.get("location")).toBeNull();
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
    for (const path of ["/api/chat", "/api/waitlist", "/api/ingest/sms"]) expect((await visit(path, SITE)).headers.get("location")).toBeNull();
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

  it("shares the sign-in with the back office's address too", () => {
    expect(authCookieDomain(ADMIN)).toBe(`.${SITE}`);
    expect(authCookieDomain(`${ADMIN}:443`)).toBe(`.${SITE}`);
  });

  it("checks both addresses after each deploy", () => {
    const workflow = readFileSync(".github/workflows/deploy-collaborator-merges.yml", "utf8");
    expect(workflow).toContain(`SITE: https://${APP}`);
    expect(workflow).toContain(`WEBSITE: https://${SITE}`);
  });
});

describe("the back office on admin.alfred", () => {
  const rewritten = (response: Response) => response.headers.get("x-middleware-rewrite");

  it("lives at admin.alfred", () => {
    expect(ADMIN_URL).toBe(`https://${ADMIN}`);
  });

  it("shows the waitlist at the top, and each tab at its own short path, keeping the query", async () => {
    expect(rewritten(await visit("/", ADMIN))).toBe(`https://${ADMIN}/team/waitlist`);
    expect(rewritten(await visit("/?source=staging", ADMIN))).toBe(`https://${ADMIN}/team/waitlist?source=staging`);
    for (const tab of ["waitlist", "feedback", "usage", "log", "announcements", "settings"]) {
      const response = await visit(`/${tab}?source=staging&status=seen`, ADMIN);
      expect(response.headers.get("location")).toBeNull();
      expect(rewritten(response)).toBe(`https://${ADMIN}/team/${tab}?source=staging&status=seen`);
    }
  });

  it("sends the tabs' own buttons (server actions post to the page) to the same page", async () => {
    expect(rewritten(await visit("/feedback?status=new", ADMIN, { method: "POST" }))).toBe(`https://${ADMIN}/team/feedback?status=new`);
    expect(rewritten(await visit("/", ADMIN, { method: "POST" }))).toBe(`https://${ADMIN}/team/waitlist`);
  });

  it("doesn't send someone signed in from the admin address's top to their home screen", async () => {
    const response = await visit("/", ADMIN, { cookie: `${SESSION}=base64-token` });
    expect(response.headers.get("location")).toBeNull();
    expect(rewritten(response)).toBe(`https://${ADMIN}/team/waitlist`);
  });

  it("keeps sign-in and /api working there, so a signed-out teammate can sign in and come back", async () => {
    for (const path of ["/login", "/signup", "/auth/callback?code=abc", "/api/auth/otp", "/api/health"]) {
      const response = await visit(path, ADMIN);
      expect(response.headers.get("location")).toBeNull();
      expect(rewritten(response)).toBeNull();
    }
  });

  it("sends any other app page on the admin address to the same page on the app", async () => {
    for (const path of ["/chat?payment=abc", "/activity", "/budgets", "/invite/abc"]) {
      const response = await visit(path, ADMIN);
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(`https://${APP}${path}`);
    }
  });

  it("moves the long /team form on the admin address to its short path", async () => {
    expect((await visit("/team/usage?range=7d", ADMIN)).headers.get("location")).toBe(`https://${ADMIN}/usage?range=7d`);
    expect((await visit("/team", ADMIN)).headers.get("location")).toBe(`https://${ADMIN}/`);
  });

  it("moves /team on the app and the website to the admin address", async () => {
    for (const host of [APP, SITE]) {
      expect((await visit("/team", host)).headers.get("location")).toBe(`https://${ADMIN}/`);
      for (const tab of ["waitlist", "feedback", "usage", "log", "announcements", "settings"]) {
        const response = await visit(`/team/${tab}?source=staging`, host);
        expect(response.status).toBe(307);
        expect(response.headers.get("location")).toBe(`https://${ADMIN}/${tab}?source=staging`);
      }
    }
  });

  it("leaves /team alone on local and preview addresses", async () => {
    for (const host of ["localhost:3124", "127.0.0.1:3125", "alfred-9qcb.vercel.app"]) {
      const response = await visit("/team/feedback", host);
      expect(response.headers.get("location")).toBeNull();
      expect(rewritten(response)).toBeNull();
    }
    expect(teamBase("localhost:3124")).toBe("/team/");
    expect(teamBase(ADMIN)).toBe("/");
  });

  it("lets the admin address save through its own /api", () => {
    const write = (origin: string) => isCrossSiteWrite({ method: "POST", url: `https://${ADMIN}/api/feedback`, headers: new Headers({ origin }) });
    expect(write(`https://${ADMIN}`)).toBe(false);
    expect(write(`https://${APP}`)).toBe(true);
  });
});
