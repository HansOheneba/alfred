import { createHash } from "node:crypto";
import { isIP } from "node:net";

function callerAddress(request: Request): string {
  const forwarded = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "";
  const candidate = forwarded.length > 256 ? "" : forwarded.split(",", 1)[0].trim();
  return isIP(candidate) ? candidate.toLowerCase() : "unknown";
}

const bucket = (prefix: string, value: string) => `${prefix}:${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;

export function callerBucket(request: Request, prefix: string): string {
  return bucket(prefix, callerAddress(request));
}

export function callerNetworkBucket(request: Request, prefix: string): string {
  const address = callerAddress(request);
  return bucket(prefix, isIP(address) === 6 ? `${ipv6Prefix64(address)}::/64` : address);
}

export function ipv6Prefix64(address: string): string {
  const [head, tail = ""] = address.split("%", 1)[0].split("::");
  const parts = (text: string) => (text ? text.split(":") : []);
  const left = parts(head);
  const right = parts(tail);
  const width = (list: string[]) => list.reduce((sum, part) => sum + (part.includes(".") ? 2 : 1), 0);
  const groups = address.includes("::") ? [...left, ...Array(Math.max(0, 8 - width(left) - width(right))).fill("0"), ...right] : left;
  return groups.slice(0, 4).map((group) => (group.includes(".") ? group : (parseInt(group, 16) || 0).toString(16))).join(":");
}
