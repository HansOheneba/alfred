import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_URL, APP_URL, SITE_URL } from "@/lib/config";
import { ADMIN_HOST, APP_HOST, SHARED_COOKIE_DOMAIN, SITE_HOST, hostOf } from "@/lib/web/cookie-domain";
import { isTeamTab } from "@/lib/web/team-paths";

export { authCookieDomain } from "@/lib/web/cookie-domain";

/** Pages that belong to the website. Everything else on the website's address is the app. */
const SITE_PAGES = new Set(["/privacy", "/terms", "/joined"]);
/** Supabase keeps sessions for 400 days; a moved cookie keeps the same life. */
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

const isSessionCookie = (name: string) => name.startsWith("sb-") && name.includes("-auth-token");

/**
 * The website lives on alfred.designtechie.com and the app on
 * app.alfred.designtechie.com, both served by this one project.
 * On the website's address, "/" is the beta page (with Open Alfred for someone
 * signed in, whose sign-in is shared with the app), Privacy, Terms and the joined page stay,
 * and /api keeps answering the bot, phone relays and shortcuts, which don't
 * follow redirects. Any other page moves to the same page on the app, taking
 * the sign-in along. On the app's address, /beta goes to the website.
 *
 * The team's back office lives on admin.alfred: its tabs sit at the top there
 * (see adminRewrite), sign-in and /api work, and any other page moves to the
 * app. /team on the app or the website moves to the admin address. Local and
 * preview addresses keep /team as it is.
 */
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

/** Signing in on the admin address: the sign-in pages and the link back from an emailed code or Google. */
const ADMIN_SIGN_IN = (pathname: string) => pathname === "/login" || pathname === "/signup" || pathname === "/auth" || pathname.startsWith("/auth/");

/** The tab a path on the admin address shows: "/" is the waitlist, "/feedback" is Feedback. */
function adminTab(pathname: string): string | null {
  if (pathname === "/") return "waitlist";
  const tab = pathname.slice(1);
  return isTeamTab(tab) ? tab : null;
}

function routeAdmin(pathname: string, search: string): NextResponse | null {
  if (adminTab(pathname) || ADMIN_SIGN_IN(pathname)) return null;
  // The long /team/... form still works there, at its short address.
  if (isTeamPath(pathname)) return NextResponse.redirect(`${ADMIN_URL}${pathname.slice("/team".length) || "/"}${search}`, 307);
  return NextResponse.redirect(`${APP_URL}${pathname}${search}`, 307);
}

/**
 * On the admin address, the page a tab's short path shows: "/" and "/waitlist" are
 * /team/waitlist, keeping the query. Any method, so the tabs' own buttons (server
 * actions, which post to the page's address) reach the same page.
 */
export function adminRewrite(request: NextRequest): URL | null {
  if (hostOf(request.headers.get("host")) !== ADMIN_HOST) return null;
  const tab = adminTab(request.nextUrl.pathname);
  if (!tab) return null;
  // Same address, so the page still sees the admin host (its links, and the action origin check).
  const target = request.nextUrl.clone();
  target.pathname = `/team/${tab}`;
  return target;
}

/** Moves the sign-in from a cookie only this address could read to one both addresses share. */
function shareSignIn(response: NextResponse, session: { name: string; value: string }[]): NextResponse {
  for (const { name, value } of session) {
    // Clear the old cookie that only this address could read, then save it for both addresses.
    response.headers.append("Set-Cookie", `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`);
    response.headers.append("Set-Cookie", `${name}=${value}; Domain=${SHARED_COOKIE_DOMAIN}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax; Secure`);
  }
  return response;
}
