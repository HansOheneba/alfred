import { NextResponse, type NextRequest } from "next/server";

import { APP_URL, SITE_URL } from "@/lib/config";
import { APP_HOST, SHARED_COOKIE_DOMAIN, SITE_HOST, hostOf } from "@/lib/web/cookie-domain";

export { authCookieDomain } from "@/lib/web/cookie-domain";

/** Pages that belong to the website. Everything else on the website's address is the app. */
const SITE_PAGES = new Set(["/privacy", "/terms"]);
/** Supabase keeps sessions for 400 days; a moved cookie keeps the same life. */
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

const isSessionCookie = (name: string) => name.startsWith("sb-") && name.includes("-auth-token");

/**
 * The website lives on alfred.designtechie.com and the app on
 * app.alfred.designtechie.com, both served by this one project.
 * On the website's address, "/" is the beta page (with Open Alfred for someone
 * signed in, whose sign-in is shared with the app), Privacy and Terms stay,
 * and /api keeps answering the bot, phone relays and shortcuts, which don't
 * follow redirects. Any other page moves to the same page on the app, taking
 * the sign-in along. On the app's address, /beta goes to the website.
 */
export function routeByHost(request: NextRequest): NextResponse | null {
  const host = hostOf(request.headers.get("host"));
  const { pathname, search } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  if (host === APP_HOST) {
    return isBetaPath(pathname) ? NextResponse.redirect(`${SITE_URL}/${search}`, 307) : null;
  }
  if (host !== SITE_HOST) return null;

  if (SITE_PAGES.has(pathname)) return null;
  if (isBetaPath(pathname)) return NextResponse.redirect(`${SITE_URL}/${search}`, 307);
  const session = request.cookies.getAll().filter((cookie) => isSessionCookie(cookie.name));
  if (pathname === "/" && session.length === 0) return NextResponse.rewrite(new URL(`/beta${search}`, request.url));
  if (pathname === "/") return shareSignIn(NextResponse.rewrite(new URL(`/beta/member${search}`, request.url)), session);
  return shareSignIn(NextResponse.redirect(`${APP_URL}${pathname}${search}`, 307), session);
}

const isBetaPath = (pathname: string) => pathname === "/beta" || pathname === "/beta/member";

/** Moves the sign-in from a cookie only this address could read to one both addresses share. */
function shareSignIn(response: NextResponse, session: { name: string; value: string }[]): NextResponse {
  for (const { name, value } of session) {
    // Clear the old cookie that only this address could read, then save it for both addresses.
    response.headers.append("Set-Cookie", `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`);
    response.headers.append("Set-Cookie", `${name}=${value}; Domain=${SHARED_COOKIE_DOMAIN}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax; Secure`);
  }
  return response;
}
