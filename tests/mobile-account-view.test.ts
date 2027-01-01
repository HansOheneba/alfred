import { describe, expect, it } from "vitest";

import { exportName, newEmailReady, passwordNotes, passwordReady } from "../apps/mobile/src/lib/account-view";

describe("Account in the app", () => {
  it("takes a new email only when it is an address and a different one", () => {
    expect(newEmailReady(" Hello.Ama@example.com ", "ama.mensah@example.com")).toBe(true);
    expect(newEmailReady("AMA.mensah@example.com", "ama.mensah@example.com")).toBe(false);
    expect(newEmailReady("hello.ama@", "ama.mensah@example.com")).toBe(false);
  });

  it("turns password boxes red only after a try, and praises a long enough one at once", () => {
    expect(passwordNotes("mango", "", false)).toEqual({ fit: "none", again: "none" });
    expect(passwordNotes("mango", "mango", true)).toEqual({ fit: "weak", again: "none" });
    expect(passwordNotes("Mango-tree-42", "mango", false)).toEqual({ fit: "none", again: "none" });
    expect(passwordNotes("Mango-tree-42", "Mango-tree-4", true)).toEqual({ fit: "none", again: "different" });
    expect(passwordNotes("é".repeat(37), "", false).fit).toBe("long");
  });

  it("saves only a password typed the same twice", () => {
    expect(passwordReady("Mango-tree-42", "Mango-tree-42")).toBe(true);
    expect(passwordReady("Mango-tree-42", "Mango-tree-43")).toBe(false);
    expect(passwordReady("mango", "mango")).toBe(false);
  });

  it("names the download after the day", () => {
    expect(exportName(new Date("2026-12-29T10:00:00Z"))).toBe("alfred-data-2026-12-29.zip");
  });
});
