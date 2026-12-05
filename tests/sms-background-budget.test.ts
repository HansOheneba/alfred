import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ owner: vi.fn(), ingest: vi.fn(), after: vi.fn(), query: vi.fn(), preferences: vi.fn(), mentions: vi.fn(), recover: vi.fn(), drain: vi.fn() }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/bank/service", () => ({ ownerForToken: mocks.owner, ingestBankMessages: mocks.ingest, announceWhenQuiet: vi.fn() }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ projectRef: "fixture" }) }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { async allow() { return true; } } }));
vi.mock("@/lib/notifications/store", () => ({ loadNotificationPreferences: mocks.preferences }));
vi.mock("@/lib/bank/notices", () => ({ recoverIncomingPaymentMentions: mocks.mentions }));
vi.mock("@/lib/notifications/service", () => ({ recoverPaymentNotifications: mocks.recover, drainOwnerNotifications: mocks.drain }));
vi.mock("@/lib/bank/automation", async (load) => {
  const actual = await load<typeof import("@/lib/bank/automation")>();
  return { deliverBankAutomation: vi.fn(actual.deliverBankAutomation) };
});
import { POST, maxDuration } from "@/app/api/ingest/sms/route";
import { deliverBankAutomation } from "@/lib/bank/automation";

const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", messageId = "22222222-2222-4222-8222-222222222222";
const start = new Date("2026-11-03T12:00:00Z");
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(start);
  mocks.owner.mockImplementation(async () => { vi.setSystemTime(start.getTime() + 3_000); return { profile: { profileId: ownerId }, testMode: false }; });
  mocks.ingest.mockImplementation(async () => { vi.setSystemTime(start.getTime() + 12_000); return { outcomes: [], found: 1, duplicates: 0, durableMessageIds: [messageId] }; });
  mocks.preferences.mockResolvedValue({ paymentMentions: false, paymentPush: false, billReminders: false, weeklyOverview: false });
});
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

async function receive() {
  const response = await POST(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { authorization: "Bearer alf_fixture_only", "content-type": "application/json" }, body: JSON.stringify({ receivedAt: new Date(start.getTime() - 60_000).toISOString(), text: "Payment received for GHS 25.00 from Fictional Payer Current Balance: GHS 125.00. Transaction ID: 10000000001." }) }));
  expect(response.status).toBe(200);
  // Delivery first, then telling the setup walkthrough the automation is on.
  expect(mocks.after).toHaveBeenCalledTimes(2);
  return mocks.after.mock.calls[0][0] as () => Promise<void>;
}

describe("SMS background delivery has room to finish without exceeding its invocation", () => {
  it("reserves a sixty-second route duration for ingestion plus independent delivery", () => { expect(maxDuration).toBe(60); });
  it("gives the delayed callback a bounded delivery budget", async () => {
    const callback = await receive();
    expect(deliverBankAutomation).not.toHaveBeenCalled();
    vi.setSystemTime(start.getTime() + 20_000);
    await callback();
    expect(deliverBankAutomation).toHaveBeenCalledExactlyOnceWith(expect.anything(), { profileId: ownerId }, start.getTime() + 45_000);
    expect(mocks.preferences).toHaveBeenCalledOnce();
    expect(mocks.mentions).not.toHaveBeenCalled(); expect(mocks.recover).not.toHaveBeenCalled(); expect(mocks.drain).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it("gives an expired invocation no new budget and starts no preference queries", async () => {
    const callback = await receive();
    vi.setSystemTime(start.getTime() + 56_000);
    await callback();
    expect(deliverBankAutomation).toHaveBeenCalledExactlyOnceWith(expect.anything(), { profileId: ownerId }, start.getTime() + 55_000);
    expect(mocks.preferences).not.toHaveBeenCalled(); expect(mocks.mentions).not.toHaveBeenCalled(); expect(mocks.recover).not.toHaveBeenCalled(); expect(mocks.drain).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it("caps late delivery at the original invocation deadline", async () => {
    const callback = await receive();
    vi.setSystemTime(start.getTime() + 45_000);
    await callback();
    expect(deliverBankAutomation).toHaveBeenCalledExactlyOnceWith(expect.anything(), { profileId: ownerId }, start.getTime() + 55_000);
  });
});
