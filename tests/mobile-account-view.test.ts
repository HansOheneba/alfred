import { describe, expect, it } from "vitest";

import { exportName, newEmailReady, passwordNotes, passwordReady } from "../apps/mobile/src/lib/account-view";

describe("Account in the app", () => {
  it("takes a new email only when it is an address and a different one", () => {
    expect(newEmailReady(" Hello.Ama@example.com ", "ama.mensah@example.com")).toBe(true);
    expect(newEmailReady("AMA.mensah@example.com", "ama.mensah@example.com")).toBe(false);
    expect(newEmailReady("hello.ama@", "ama.mensah@example.com")).toBe(false);
  });

  it("turns password boxes red only after a try, and praises a long enough one at once", () => {
    expect(passwordNotes("mango", "", false)).toEqual({ length: "none", again: "none" });
    expect(passwordNotes("mango", "mango", true)).toEqual({ length: "short", again: "none" });
    expect(passwordNotes("mango-tree-42", "mango", false)).toEqual({ length: "good", again: "none" });
    expect(passwordNotes("mango-tree-42", "mango-tree-4", true)).toEqual({ length: "good", again: "different" });
    expect(passwordNotes("é".repeat(37), "", false).length).toBe("long");
  });

  it("saves only a password typed the same twice", () => {
    expect(passwordReady("mango-tree-42", "mango-tree-42")).toBe(true);
    expect(passwordReady("mango-tree-42", "mango-tree-43")).toBe(false);
    expect(passwordReady("mango", "mango")).toBe(false);
  });

  it("names the download after the day", () => {
    expect(exportName(new Date("2026-12-29T10:00:00Z"))).toBe("alfred-data-2026-12-29.zip");
  });
});
