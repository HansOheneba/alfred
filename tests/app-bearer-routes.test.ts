import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111", MESSAGE = "22222222-2222-4222-8222-222222222222", PRESENCE = "33333333-3333-4333-8333-333333333333";
const snapshot = { initialized: true, unreadCount: 0, latestMessageId: MESSAGE };
const mocks = vi.hoisted(() => ({ gotIt: vi.fn(), later: vi.fn(), keep: vi.fn(), read: vi.fn(), update: vi.fn(), budgetAlerts: vi.fn() }));
vi.mock("@/lib/supabase/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/supabase/session")>()), getAuthUser: async () => ({ id: OWNER, email: "ama@example.invalid" }) }));
vi.mock("@/lib/web/api", () => ({ requireOwner: async () => ({ profile: { profileId: OWNER }, settings: { supabase: {} } }) }));
vi.mock("@/lib/web/invited", () => ({ notInvitedResponse: async () => null }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/accounts/team-announcement-reply", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/accounts/team-announcement-reply")>()), gotIt: mocks.gotIt }));
vi.mock("@/lib/notifications/messages", () => ({ createMessageNotificationStore: () => ({ available: async () => true, snapshot: async () => snapshot, initialize: vi.fn(), read: mocks.read, update: mocks.update }) }));
vi.mock("@/lib/reminders/checkin-delivery", () => ({ pendingCheckin: vi.fn(), nothingToLog: vi.fn(), skipRestOfToday: vi.fn(), checkinsLaterToday: mocks.later }));
vi.mock("@/lib/reminders/checkin-chat", () => ({ nothingReply: vi.fn(), postFewerCheckins: vi.fn(), postFreshStart: vi.fn(), postKeepAnswer: mocks.keep, postNothingToLog: vi.fn() }));
vi.mock("@/lib/reminders/budget-alerts", () => ({ saveBudgetAlerts: mocks.budgetAlerts }));

import { POST as postAnnouncement } from "@/app/api/chat/announcement/route";
import { PATCH as patchNotifications, POST as postNotifications } from "@/app/api/chat/notifications/route";
import { POST as postCheckins } from "@/app/api/checkins/route";
import { POST as postReminders } from "@/app/api/settings/reminders/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue(true);
  mocks.update.mockResolvedValue({});
  mocks.later.mockResolvedValue({ date: "2026-12-11", later: ["evening"] });
});

describe.each([
  { name: "POST /api/chat/notifications", handler: postNotifications, method: "POST", body: { op: "read", messageId: MESSAGE, presenceId: PRESENCE, active: true }, effect: mocks.read },
  { name: "PATCH /api/chat/notifications", handler: patchNotifications, method: "PATCH", body: { messagePreview: false }, effect: mocks.update },
  { name: "POST /api/chat/announcement", handler: postAnnouncement, method: "POST", body: { messageId: MESSAGE }, effect: mocks.gotIt },
  { name: "POST /api/checkins", handler: postCheckins, method: "POST", body: { answer: "keep" }, effect: mocks.keep },
  { name: "POST /api/settings/reminders", handler: postReminders, method: "POST", body: { budgetAlerts: false }, effect: mocks.budgetAlerts },
])("$name", ({ handler, method, body, effect }) => {
  const send = (headers: Record<string, string>) =>
    handler(new Request("https://alfred.example/api", { method, headers: { "content-type": "application/json", "x-alfred-owner": OWNER, ...headers }, body: JSON.stringify(body) }));

  it("takes the iPhone app's token, which comes without an Origin", async () => {
    expect((await send({ authorization: "Bearer fictional.app.token" })).status).toBe(200);
    expect(effect).toHaveBeenCalledOnce();
  });

  it("takes the web page's own origin", async () => {
    expect((await send({ origin: "https://alfred.example", cookie: "session=1" })).status).toBe(200);
    expect(effect).toHaveBeenCalledOnce();
  });

  it.each([
    ["a cookie with no Origin", { cookie: "session=1" }],
    ["a cookie from another site", { cookie: "session=1", origin: "https://elsewhere.example" }],
    ["a header that isn't a Bearer token", { cookie: "session=1", authorization: "Basic abc" }],
  ])("still refuses %s", async (_name, headers) => {
    expect((await send(headers as Record<string, string>)).status).toBe(403);
    expect(effect).not.toHaveBeenCalled();
  });
});
