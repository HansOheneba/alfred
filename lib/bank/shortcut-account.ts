import { createHash } from "node:crypto";

export function shortcutAccount(ownerId: string): string {
  return createHash("sha256").update(`alfred-shortcut-account:${ownerId}`).digest("hex").slice(0, 16);
}
