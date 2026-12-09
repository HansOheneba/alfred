import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { automationPreviewBypassesAuth } from "@/lib/preview/access";
import { HOME_COOKIE, HOME_PATHS, readHome } from "@/lib/web/home";
import { hiddenAccountsRedirect } from "@/lib/web/hidden-accounts";
import { moveOffOldAddress } from "@/lib/web/old-address";
import { adminRewrite, authCookieDomain, routeByHost } from "@/lib/web/hosts";
import { isCrossSiteWrite } from "@/lib/web/cross-site";

export async function proxy(request: NextRequest) {
  if (isCrossSiteWrite(request)) {
    return NextResponse.json({ ok: false, text: "Use Alfred from its own page." }, { status: 403, headers: { "cache-control": "no-store" } });
  }
  // These three read-only fictional pages need no account session. Keep their
  // hosted previews free of auth refreshes while real routes retain this proxy.
  if (automationPreviewBypassesAuth(request.nextUrl.pathname, request.method, process.env)) return NextResponse.next();
  const moved = moveOffOldAddress(request);
  if (moved) return moved;
  const routed = routeByHost(request);
  if (routed) return routed;
  const hidden = hiddenAccountsRedirect(request);
  if (hidden) return hidden;
  // A back-office tab on the admin address still refreshes the sign-in like any page.
  const rewrite = adminRewrite(request);
  const pass = () => (rewrite ? NextResponse.rewrite(rewrite, { request }) : NextResponse.next({ request }));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) return pass();

  let response = pass();
  const supabase = createServerClient(url, anonKey, {
    cookieOptions: { domain: authCookieDomain(request.headers.get("host")) },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = pass();
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });
  // getClaims verifies the asymmetric session JWT locally (keys are cached per
  // instance) and refreshes it when expired, so most requests skip an Auth round trip.
  const { data } = await supabase.auth.getClaims();
  if (data?.claims && !rewrite && request.nextUrl.pathname === "/" && request.method === "GET") {
    // The installed app starts at "/". Send signed-in people straight to their home
    // screen instead of rendering a sign-in gate that then redirects in the browser.
    const home = request.nextUrl.clone();
    home.pathname = HOME_PATHS[readHome(request.cookies.get(HOME_COOKIE)?.value)];
    const redirect = NextResponse.redirect(home);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

export const config = {
  // Skip static files, the service worker, and endpoints that authenticate with their own secrets.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw.js|alfred-push-sw\\.js$|offline.html|manifest.webmanifest|api/telegram/webhook|api/cron|api/ingest|.*\\.(?:png|jpg|jpeg|svg|ico|webp|mp4|shortcut)$).*)",
  ],
};
