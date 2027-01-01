import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_URL, APP_URL, SITE_URL } from "@/lib/config";
import { ADMIN_HOST, APP_HOST, SHARED_COOKIE_DOMAIN, SITE_HOST, hostOf } from "@/lib/web/cookie-domain";
import { isTeamTab } from "@/lib/web/team-paths";

export { authCookieDomain } from "@/lib/web/cookie-domain";

const SITE_PAGES = new Set(["/privacy", "/privacy/providers", "/terms", "/support", "/joined"]);
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

const isSessionCookie = (name: string) => name.startsWith("sb-") && name.includes("-auth-token");

export function routeByHost(request: NextRequest): NextResponse | null {
  const host = hostOf(request.headers.get("host"));
  const { pathname, search } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  if (host === ADMIN_HOST) return routeAdmin(pathname, search);
  if ((host === APP_HOST || host === SITE_HOST) && isTeamPath(pathname)) {
    return NextResponse.redirect(`${ADMIN_URL}${pathname.slice("/team".length) || "/"}${search}`, 307);
  }

  if (host === APP_HOST) {
    return isBetaPath(pathname) ? NextResponse.redirect(`${SITE_URL}/${search}`, 307) : null;
  }
  if (host !== SITE_HOST) return null;

  if (SITE_PAGES.has(pathname) || pathname.startsWith("/joined/")) return null;
  if (isBetaPath(pathname)) return NextResponse.redirect(`${SITE_URL}/${search}`, 307);
  const session = request.cookies.getAll().filter((cookie) => isSessionCookie(cookie.name));
  if (pathname === "/" && session.length === 0) return NextResponse.rewrite(new URL(`/beta${search}`, request.url));
  if (pathname === "/") return shareSignIn(NextResponse.rewrite(new URL(`/beta/member${search}`, request.url)), session);
  return shareSignIn(NextResponse.redirect(`${APP_URL}${pathname}${search}`, 307), session);
}

const isBetaPath = (pathname: string) => pathname === "/beta" || pathname === "/beta/member";
const isTeamPath = (pathname: string) => pathname === "/team" || pathname.startsWith("/team/");

const ADMIN_SIGN_IN = (pathname: string) => pathname === "/login" || pathname === "/signup" || pathname === "/auth" || pathname.startsWith("/auth/");

function adminTab(pathname: string): string | null {
  if (pathname === "/") return "waitlist";
  const tab = pathname.slice(1);
  return isTeamTab(tab) ? tab : null;
}

function routeAdmin(pathname: string, search: string): NextResponse | null {
  if (adminTab(pathname) || ADMIN_SIGN_IN(pathname)) return null;
  if (isTeamPath(pathname)) return NextResponse.redirect(`${ADMIN_URL}${pathname.slice("/team".length) || "/"}${search}`, 307);
  return NextResponse.redirect(`${APP_URL}${pathname}${search}`, 307);
}

export function adminRewrite(request: NextRequest): URL | null {
  if (hostOf(request.headers.get("host")) !== ADMIN_HOST) return null;
  const tab = adminTab(request.nextUrl.pathname);
  if (!tab) return null;
  const target = request.nextUrl.clone();
  target.pathname = `/team/${tab}`;
  return target;
}

function shareSignIn(response: NextResponse, session: { name: string; value: string }[]): NextResponse {
  for (const { name, value } of session) {
    response.headers.append("Set-Cookie", `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`);
    response.headers.append("Set-Cookie", `${name}=${value}; Domain=${SHARED_COOKIE_DOMAIN}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax; Secure`);
  }
  return response;
}
