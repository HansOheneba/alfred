import { createECDH, generateKeyPairSync, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { TeamAnnouncementCard } from "@/app/chat/team-announcement-card";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { toThreadMessage } from "@/lib/accounts/thread";
import { GOT_IT_REPLY, gotIt, isMessageId } from "@/lib/accounts/team-announcement-reply";
import { historyBody } from "@/lib/finance/context";

import { pushPlatform } from "@/lib/notifications/platform";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";
import { announcementPayload, encryptedBody, sendAnnouncementPush, type PushConfiguration, type PushSubscriptionRecord } from "@/lib/notifications/push";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
// Alfred opened from an iPhone's Home Screen: no Safari token, still an iPhone.
const IPHONE_HOME_SCREEN = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";

describe("which phone a notification subscription is on", () => {
  it("is an iPhone or an Android phone only when the browser says so", () => {
    expect(pushPlatform(IPHONE)).toBe("iphone");
    expect(pushPlatform(IPHONE_HOME_SCREEN)).toBe("iphone");
    expect(pushPlatform(ANDROID)).toBe("android");
  });

  it("counts computers, tablets and unknown browsers as neither", () => {
    for (const ua of [MAC, IPAD, ANDROID_TABLET, "", null, undefined]) expect(pushPlatform(ua)).toBe("other");
  });
});

// Synthetic keys; nothing here reaches a real push service.
function phone(endpoint = "https://web.push.apple.com/synthetic-no-send"): PushSubscriptionRecord {
  const client = createECDH("prime256v1"); client.generateKeys();
  return { endpoint, expirationTime: null, keys: { p256dh: client.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
}
function vapid(): PushConfiguration {
  const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  return { publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url"), privateKey: jwk.d!, subject: "mailto:synthetic@example.invalid" };
}
const ANNOUNCEMENT_ID = "33333333-3333-4333-8333-333333333333";

/** The push worker, run on its own, with what it shows and opens recorded. */
async function pushWorker() {
  const source = await readFile(new URL("../public/alfred-push-sw.js", import.meta.url), "utf8");
  const handlers = new Map<string, (event: unknown) => void>();
  const shown: { title: string; options: { body: string; data: { kind: string }; tag?: string } }[] = [];
  const opened: string[] = [];
  let done: Promise<unknown> | undefined;
  const worker = {
    location: { origin: "https://alfred.example" },
    registration: { showNotification: async (title: string, options: (typeof shown)[number]["options"]) => { shown.push({ title, options }); } },
    clients: { matchAll: async () => [], openWindow: async (url: string) => { opened.push(url); } },
    addEventListener: (name: string, fn: (event: unknown) => void) => handlers.set(name, fn),
  };
  vm.runInNewContext(source, { self: worker, URL, Object, setTimeout, clearTimeout });
  return {
    shown, opened,
    async push(payload: unknown) { handlers.get("push")!({ data: { json: () => payload }, waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; },
    async tap(index: number) { handlers.get("notificationclick")!({ notification: { close: () => {}, data: shown[index].options.data }, waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; },
  };
}

describe("an announcement on the phone", () => {
  const announcement = { id: ANNOUNCEMENT_ID, title: "Something new in Alfred", text: "Your MoMo payment texts can now log themselves." };

  it("is titled with the team's title, says the message, and opens Chat", async () => {
    const worker = await pushWorker();
    await worker.push(announcementPayload(announcement));
    expect(worker.shown).toEqual([{ title: announcement.title, options: { body: announcement.text, data: { kind: "message" }, tag: `alfred-announcement-${ANNOUNCEMENT_ID}` } }]);
    await worker.tap(0);
    expect(worker.opened).toEqual(["https://alfred.example/chat"]);
  });

  it("still shows as Alfred's message on a phone whose worker predates announcements", async () => {
    const worker = await pushWorker();
    const older: Record<string, unknown> = { ...announcementPayload(announcement) };
    delete older.announcement;
    await worker.push(older);
    expect(worker.shown[0]).toMatchObject({ title: "New message", options: { body: announcement.text } });
    await worker.tap(0);
    expect(worker.opened).toEqual(["https://alfred.example/chat"]);
  });

  it("puts the message on one line for the lock screen and refuses anything too long or odd", () => {
    expect(announcementPayload({ ...announcement, text: "First line.\n\nSecond   line." }).notification.body).toBe("First line. Second line.");
    expect(() => announcementPayload({ ...announcement, title: "x".repeat(81) })).toThrow();
    expect(() => announcementPayload({ ...announcement, text: "x".repeat(401) })).toThrow();
    expect(() => announcementPayload({ ...announcement, title: "Bad\u202etitle" })).toThrow();
    expect(() => announcementPayload({ ...announcement, id: "not-an-id" })).toThrow();
  });

  it("fits a push even at the longest title and message in wide characters", async () => {
    await expect(encryptedBody(phone(), announcementPayload({ id: ANNOUNCEMENT_ID, title: "₵".repeat(80), text: "₵".repeat(400) }))).resolves.toBeInstanceOf(Uint8Array);
  });

  it("is kept for a day by the push service", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const response = await sendAnnouncementPush(phone(), vapid(), announcement, async (url, init) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
      return new Response(null, { status: 201 });
    });
    expect(response.status).toBe(201);
    expect(calls[0].url).toBe("https://web.push.apple.com/synthetic-no-send");
    expect(calls[0].headers).toMatchObject({ TTL: "86400", "Content-Encoding": "aes128gcm" });
  });
});

const AMA = "00000000-0000-4000-8000-0000000000d1";

describe.skipIf(!hasPglite)("an announcement in Chat", () => {
  let db: Database;
  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, AMA, "ama@example.com", "Ama");
    await db.query("insert into public.conversations (owner_id) values ($1) on conflict do nothing", [AMA]);
    mocks.query.mockImplementation(async (_settings: unknown, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("reads back as Alfred's message with the title for its card", async () => {
    await db.query(`insert into public.messages (conversation_id, owner_id, channel, role, body, client_id, intent, meta)
      select id, owner_id, 'web', 'assistant', 'Your MoMo payment texts can now log themselves.', 'team_announce_x1', 'announcement:team', '{"teamAnnouncement":{"title":"Something new in Alfred"}}'::jsonb
      from public.conversations where owner_id = $1`, [AMA]);
    const [message] = await createSupabaseMessageLog({} as never).listRecent(AMA, 5);
    expect(message).toMatchObject({ role: "assistant", body: "Your MoMo payment texts can now log themselves.", teamAnnouncement: { title: "Something new in Alfred" } });
    expect(toThreadMessage(message).teamAnnouncement).toEqual({ title: "Something new in Alfred" });
  });

  it("shows New, the title, the message and Got it, until they've tapped it", () => {
    const html = renderToStaticMarkup(createElement(TeamAnnouncementCard, { id: "m1", title: "Something new in Alfred", text: "Line one.\nLine two.", onGotIt: () => {} }));
    expect(html).toContain(">New<");
    expect(html).toContain("<h2>Something new in Alfred</h2>");
    expect(html).toContain("<p>Line one.\nLine two.</p>");
    expect(html).toMatch(/<button[^>]*>Got it<\/button>/);
    expect(html.match(/<button/g)).toHaveLength(1);
    const after = renderToStaticMarkup(createElement(TeamAnnouncementCard, { id: "m1", title: "Something new in Alfred", text: "Hi.", gotIt: true, onGotIt: () => {} }));
    expect(after).not.toContain("<button");
  });

  it("after Got it, keeps the tap on their card and Alfred asks if there's anything to log, once", async () => {
    const BEN = "00000000-0000-4000-8000-0000000000d2";
    await addPerson(db, BEN, "ben@example.com", "Ben");
    await db.query("insert into public.conversations (owner_id) values ($1) on conflict do nothing", [BEN]);
    const card = (await db.query<{ id: string }>(`insert into public.messages (conversation_id, owner_id, channel, role, body, client_id, intent, meta)
      select id, owner_id, 'web', 'assistant', 'Set it up once.', 'team_announce_x3', 'announcement:team', '{"teamAnnouncement":{"title":"Automated logging"}}'::jsonb
      from public.conversations where owner_id = $1 returning id::text`, [AMA])).rows[0].id;
    // Someone else's tap on Ama's card changes nothing.
    await gotIt({} as never, BEN, card);
    expect((await db.query("select 1 from public.messages where owner_id = $1", [BEN])).rows).toEqual([]);
    await gotIt({} as never, AMA, card);
    await gotIt({} as never, AMA, card);
    const recent = await createSupabaseMessageLog({} as never).listRecent(AMA, 10);
    expect(recent.find((message) => message.body === "Set it up once.")?.teamAnnouncement).toEqual({ title: "Automated logging", gotIt: true });
    expect(recent.filter((message) => message.body === GOT_IT_REPLY)).toHaveLength(1);
    expect(recent.at(-1)).toMatchObject({ role: "assistant", body: "Anything to log today?" });
    expect(isMessageId(card)).toBe(true);
    expect(isMessageId("'; drop table messages; --")).toBe(false);
  });

  it("reads to Alfred as news from the team, with its title, so it can talk about it", () => {
    expect(historyBody({ body: "Set it up once.", teamAnnouncement: { title: "Automated logging" } })).toBe("News from the Alfred team, “Automated logging”: Set it up once.");
    expect(historyBody({ body: "Logged." })).toBe("Logged.");
  });
});
