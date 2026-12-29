import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { SHORTCUT_ICLOUD } from "@/lib/onboarding/balance-texts";

describe("the shortcut's iCloud link", () => {
  it("is an iCloud shortcut link", () => {
    expect(SHORTCUT_ICLOUD.url).toMatch(/^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/);
  });

  it("was shared from the shortcut file as it is now: after changing the file, add it in Shortcuts, copy its iCloud link and update both", () => {
    const file = readFileSync(join(process.cwd(), "public", "Send to Alfred.shortcut"));
    expect(createHash("sha256").update(file).digest("hex")).toBe(SHORTCUT_ICLOUD.fileSha256);
  });
});
