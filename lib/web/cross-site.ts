const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * A change to Alfred's data (POST, PUT, PATCH, DELETE under /api) from a page on
 * another address. Browsers send Origin with every such request, so a page on
 * any other site, including other designtechie.com addresses that share the
 * sign-in cookie's "same site", can't save anything as the signed-in person.
 * Requests with no Origin come from the bot, shortcuts, the Mac collector and
 * schedules, which carry their own keys and no cookies, so they pass.
 */
export function isCrossSiteWrite(request: { method: string; url: string; headers: Headers }): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return false;
  const url = new URL(request.url);
  if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) return false;
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  return origin !== url.origin;
}
