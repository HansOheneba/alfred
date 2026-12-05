import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { isStopToken, stopNewsEmails } from "@/lib/email/news";

/** A mail app's own Unsubscribe button (List-Unsubscribe-Post, RFC 8058): turns news emails off, no page. */
export async function POST(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("t");
  if (!isStopToken(token)) return new Response(null, { status: 400 });
  try {
    await stopNewsEmails(getDatabaseSettings(), token);
    return new Response(null, { status: 200, headers: { "cache-control": "no-store" } });
  } catch (error) {
    logError("news_email_stop", error);
    return new Response(null, { status: 500 });
  }
}
