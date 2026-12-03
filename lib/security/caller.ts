import { createHash } from "node:crypto";
import { isIP } from "node:net";

/** The caller's address from Vercel's header, lower-cased, or "unknown" when it's missing or not an address. */
function callerAddress(request: Request): string {
  const forwarded = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "";
  const candidate = forwarded.length > 256 ? "" : forwarded.split(",", 1)[0].trim();
  return isIP(candidate) ? candidate.toLowerCase() : "unknown";
}

const bucket = (prefix: string, value: string) => `${prefix}:${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;

/** A short hash of the caller's address under a prefix, so no raw IP is stored and the buckets stay bounded. */
export function callerBucket(request: Request, prefix: string): string {
  return bucket(prefix, callerAddress(request));
}

/**
 * The caller's network: the first 64 bits of an IPv6 address, or the whole IPv4
 * address. One IPv6 connection usually gets a whole /64, so someone could step
 * through billions of addresses there; this bucket counts them as one caller.
 */
export function callerNetworkBucket(request: Request, prefix: string): string {
  const address = callerAddress(request);
  return bucket(prefix, isIP(address) === 6 ? `${ipv6Prefix64(address)}::/64` : address);
}

/** The first four groups of an IPv6 address, written out in full ("2001:db8:0:0"). */
export function ipv6Prefix64(address: string): string {
  const [head, tail = ""] = address.split("%", 1)[0].split("::");
  const parts = (text: string) => (text ? text.split(":") : []);
  const left = parts(head);
  const right = parts(tail);
  // An IPv4 tail ("::ffff:1.2.3.4") takes two groups.
  const width = (list: string[]) => list.reduce((sum, part) => sum + (part.includes(".") ? 2 : 1), 0);
  const groups = address.includes("::") ? [...left, ...Array(Math.max(0, 8 - width(left) - width(right))).fill("0"), ...right] : left;
  return groups.slice(0, 4).map((group) => (group.includes(".") ? group : (parseInt(group, 16) || 0).toString(16))).join(":");
}
