import { NextResponse, type NextRequest } from "next/server";

import { paymentTargetId } from "@/lib/notifications/payment-target";
import { accountsAreaOn } from "@/lib/web/accounts-area";

/**
 * Notifications sent before payments moved to Chat open /accounts?payment=….
 * While the Accounts area is hidden, those still land on the payment in Chat
 * instead of the 404 the page itself returns.
 */
export function hiddenAccountsRedirect(request: NextRequest, on = accountsAreaOn()): NextResponse | null {
  if (on || request.nextUrl.pathname !== "/accounts") return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const id = paymentTargetId(request.nextUrl.searchParams.get("payment"));
  if (!id) return null;
  const target = request.nextUrl.clone();
  target.pathname = "/chat";
  target.search = `?payment=${id}`;
  return NextResponse.redirect(target, 307);
}
