import { describe, expect, it } from "vitest";

import { simpleLog } from "@/lib/finance/simple-log";

describe("a spend whose name has a command word in it", () => {
  it("is a spend once the message says spent or paid … on/for", () => {
    expect(simpleLog("spent 3 on QA undo", "GHS")).toMatchObject({ item: "QA undo", amount: "3.00" });
    expect(simpleLog("paid 20 for car fix", "GHS")).toMatchObject({ item: "Car fix", amount: "20.00" });
  });
  it("stays a command otherwise", () => {
    expect(simpleLog("undo 3", "GHS")).toBeNull();
    expect(simpleLog("QA undo 3", "GHS")).toBeNull();
    expect(simpleLog("delete 30", "GHS")).toBeNull();
    expect(simpleLog("spent 30 on budget", "GHS")).toBeNull();
  });
});
