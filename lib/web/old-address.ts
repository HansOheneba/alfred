import { NextResponse, type NextRequest } from "next/server";

import { DASHBOARD_URL } from "@/lib/config";

export const OLD_HOST = "alfred.hansopoku.com";

export function moveOffOldAddress(request: NextRequest): NextResponse | null {
  if (request.headers.get("host")?.toLowerCase() !== OLD_HOST) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const { pathname, search } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  return NextResponse.redirect(`${DASHBOARD_URL}${pathname}${search}`, 307);
}
