import { readBody, requireOwner } from "@/lib/web/api";
import { handleSearchLog, searchLogBody } from "@/lib/web/search-log";

/**
 * Activity's search: `preview` reads whether the text is a payment, by chat's
 * rules; otherwise it saves that payment through chat's own save path.
 */
export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const input = await readBody(request, searchLogBody);
  if (input instanceof Response) return input;
  return handleSearchLog(owner, input);
}
