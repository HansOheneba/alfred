import { describe, expect, it, vi } from "vitest";

import { buildDataExport, databaseRows, EXPORT_FILES, rowsCsv } from "@/lib/accounts/export-data";

// The zip stores files uncompressed, so names and contents read straight off the bytes.
const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("Download my data", () => {
  it("puts payments and every kind of thing someone told Alfred in one zip, leaving empty ones out", async () => {
    const rows = vi.fn(async (table: string) => {
      if (table === "profiles") return [{ id: "p1", preferred_name: "Ama", currency: "GHS", terms_version: "2026-12-03" }];
      if (table === "messages") return [{ id: 1, owner_id: "p1", conversation_id: "c1", role: "user", body: "Spent 20 on lunch", created_at: new Date("2026-12-01T12:00:00Z") }];
      if (table === "feedback") return [{ id: "f1", owner_id: "p1", body: "Love it", screenshots: ["p1/f1/1.jpg"] }];
      return [];
    });
    const screenshot = vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff]));
    const zip = read(await buildDataExport({ rows, payments: async () => "date,amount\r\n", screenshot }));

    expect(rows).toHaveBeenCalledTimes(EXPORT_FILES.length);
    expect(zip).toContain("payments.csv");
    expect(zip).toContain("about-you.csv");
    expect(zip).toContain('"Ama"');
    expect(zip).toContain("chats.csv");
    expect(zip).toContain('"Spent 20 on lunch"');
    expect(zip).toContain('"2026-12-01T12:00:00.000Z"');
    expect(zip).toContain("feedback.csv");
    expect(zip).toContain("feedback-screenshots/f1-1.jpg");
    expect(screenshot).toHaveBeenCalledWith("p1/f1/1.jpg");
    expect(zip).not.toContain("budgets.csv");
    expect(zip).not.toContain("owner_id");
    expect(zip).not.toContain("conversation_id");
  });

  it("writes spreadsheets that can't run formulas", () => {
    const csv = rowsCsv([{ note: "=HYPERLINK(1)", detail: { a: 1 }, empty: null }]);
    expect(csv).toBe('note,detail,empty\r\n"\'=HYPERLINK(1)","{""a"":1}",""\r\n');
  });

  it("reads only the listed tables", async () => {
    const read = databaseRows({} as never, "p1");
    await expect(read("auth.users; --", "owner_id")).rejects.toThrow("isn't part of the download");
    await expect(read("profiles", "owner_id")).rejects.toThrow("isn't part of the download");
  });
});
