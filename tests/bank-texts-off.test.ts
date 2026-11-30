import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { bankTextsOn } from "@/lib/bank/switch";
import { POST as ingest } from "@/app/api/ingest/sms/route";
import { GET as collectorAccount } from "@/app/api/collector/account/route";
import { POST as bankToken } from "@/app/api/bank/token/route";
import { bankScreenshotReply } from "@/lib/ocr/screenshot-turn";
import type { SupabaseSettings, UserProfile } from "@/lib/config";

describe("bank texts switched off", () => {
  beforeEach(() => { delete process.env.ALFRED_BANK_TEXTS; });
  afterEach(() => { process.env.ALFRED_BANK_TEXTS = "on"; });

  it("is off unless turned on", () => {
    expect(bankTextsOn()).toBe(false);
    process.env.ALFRED_BANK_TEXTS = "on";
    expect(bankTextsOn()).toBe(true);
  });

  it("takes in no forwarded texts and answers the collector with 410", async () => {
    const sms = await ingest(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { authorization: "Bearer key" }, body: JSON.stringify({ text: "You have received GHS 50.00" }) }));
    expect(sms.status).toBe(410);
    expect((await collectorAccount(new Request("https://alfred.test/api/collector/account"))).status).toBe(410);
    expect((await bankToken()).status).toBe(410);
  });

  it("reads a bank screenshot as an ordinary image", async () => {
    const reply = await bankScreenshotReply({} as SupabaseSettings, { profileId: "p", timezone: "Africa/Accra" } as UserProfile, { text: "Payment received for GHS 50.00 from KOFI. Current Balance: GHS 120.00" } as never);
    expect(reply).toBeNull();
  });
});
