import { createHash } from "node:crypto";
import { isIP } from "node:net";

/** A short hash of the caller's address under a prefix, so no raw IP is stored and the buckets stay bounded. */
export function callerBucket(request: Request, prefix: string): string {
  const forwarded = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "";
  const candidate = forwarded.length > 256 ? "" : forwarded.split(",", 1)[0].trim();
  const address = isIP(candidate) ? candidate.toLowerCase() : "unknown";
  return `${prefix}:${createHash("sha256").update(address).digest("hex").slice(0, 16)}`;
}
