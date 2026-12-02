import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { budgetAlertPayload, checkinPayload, notificationPayload } from "@/lib/notifications/push";

// iPhone puts "from Alfred" under every web-app notification, so a title of "Alfred" reads "Alfred from Alfred".
describe("notification titles", () => {
  it("never uses Alfred as the title", () => {
    const titles = [
      checkinPayload("Morning, Mitch! Anything to log from last night?", "Morning check-in").notification.title,
      checkinPayload("Any payments to add?").notification.title,
      budgetAlertPayload("You've used 80% of Food.", "abc123").notification.title,
      ...(["payment", "bill", "weekly", "test"] as const).map((kind) => notificationPayload(kind).notification.title),
      notificationPayload("message", undefined, undefined, { id: "5b0a7c1e-2f43-4d7a-9c10-0000000000b1", text: "Hi" }).notification.title,
    ];
    for (const title of titles) expect(title).not.toBe("Alfred");
  });

  it("names the check-in", () => {
    expect(checkinPayload("Hi", "Evening check-in").notification.title).toBe("Evening check-in");
    expect(checkinPayload("Hi", "Evening check-in").checkin).toMatchObject({ title: "Evening check-in" });
    expect(() => checkinPayload("Hi", "x".repeat(41))).toThrow();
  });

  it("the device worker shows the same titles", async () => {
    const source = await readFile(new URL("../public/alfred-push-sw.js", import.meta.url), "utf8");
    expect(source).not.toMatch(/showNotification\('Alfred'/);
  });
});
