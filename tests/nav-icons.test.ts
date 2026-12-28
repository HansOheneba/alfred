import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { NAV_ICONS } from "@/app/components/nav-icons";
import { iconFingerprint, TAB_ICON_DIR } from "@/scripts/mobile-tab-icons";

describe("the iPhone app's tab icons", () => {
  it("are drawn from the web app's current icons (if not, run npm run icons:mobile)", () => {
    expect(readFileSync(path.join(TAB_ICON_DIR, "source.txt"), "utf8").trim()).toBe(iconFingerprint());
    for (const name of Object.keys(NAV_ICONS)) {
      expect(existsSync(path.join(TAB_ICON_DIR, `${name}@3x.png`))).toBe(true);
      expect(existsSync(path.join(TAB_ICON_DIR, `${name}-filled@3x.png`))).toBe(true);
    }
  });
});
