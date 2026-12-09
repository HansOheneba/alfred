import { createHash } from "node:crypto";

/**
 * Who a link is for, without saying who: the same for every link one person makes, different between people.
 * It sits in a web address and on the phone, so it is a hash, never the id or email.
 */
export function shortcutAccount(ownerId: string): string {
  return createHash("sha256").update(`alfred-shortcut-account:${ownerId}`).digest("hex").slice(0, 16);
}
