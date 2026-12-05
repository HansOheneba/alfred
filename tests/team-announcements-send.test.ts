import { createECDH, generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), gate: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ projectRef: "jcenaxceqynywmottkxu", host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { reachLine } from "@/app/team/announcements/announcement-form";
import { loadPeople, loadReach, loadSent, PUSH_BUDGET_MS, sendAnnouncement } from "@/lib/backoffice/announcements";
import { deviceCount } from "@/lib/backoffice/audience";
import { sentWhen } from "@/lib/backoffice/dates";
import { logEntry, sentence, type TeamLogRow } from "@/lib/backoffice/team-log";
import { ALFRED_STAGING_PROJECT_REF } from "@/lib/config";
import type { PushConfiguration } from "@/lib/notifications/push";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

// Synthetic people and phones; nothing here reaches a real account or push service.
const PYRO = "00000000-0000-4000-8000-0000000000b1";
const AMA = "00000000-0000-4000-8000-0000000000e1";
const KOFI = "00000000-0000-4000-8000-0000000000e2";
const ESI = "00000000-0000-4000-8000-0000000000e3";
const settings = { projectRef: "jcenaxceqynywmottkxu", host: "db.example" } as never;

function vapid(): PushConfiguration {
  const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  return { publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url"), privateKey: jwk.d!, subject: "mailto:synthetic@example.invalid" };
}
function subscription(endpoint: string) {
  const client = createECDH("prime256v1"); client.generateKeys();
  return { endpoint, expirationTime: null, keys: { p256dh: client.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
}
let phones = 0;
async function addPhone(db: Database, owner: string, platform: "iphone" | "android" | "other", host = platform === "android" ? "fcm.googleapis.com" : "web.push.apple.com", expired = false) {
  const endpoint = `https://${host}/synthetic-${++phones}`;
  await db.query(`insert into public.push_subscriptions (owner_id, endpoint_hash, subscription, platform, expires_at)
    values ($1, encode(sha256(convert_to($2::text, 'UTF8')), 'hex'), $3::jsonb, $4, $5)`, [owner, endpoint, JSON.stringify(subscription(endpoint)), platform, expired ? "2020-01-01T00:00:00Z" : null]);
  return endpoint;
}

const config = vapid();

describe.skipIf(!hasPglite)("sending an announcement from the back office", () => {
  let db: Database;
  let stagingDb: Database;
  const pick = (target: { projectRef?: string }) => (target.projectRef === ALFRED_STAGING_PROJECT_REF ? stagingDb : db);
  const chat = async (owner: string) => (await db.query<{ body: string; intent: string; meta: unknown; client_id: string }>("select body, intent, meta, client_id from public.messages where owner_id = $1 order by created_at", [owner])).rows;
  const pushed: string[] = [];
  const accept = vi.fn(async (url: string | URL | Request) => { pushed.push(String(url)); return new Response(null, { status: 201 }); });

  beforeAll(async () => {
    [db, stagingDb] = await Promise.all([migratedDatabase(), migratedDatabase()]);
    await addPerson(db, PYRO, "pyro@example.com", "Pyro");
    await db.query("insert into public.team_members (profile_id) values ($1)", [PYRO]);
  }, 120_000);
  afterAll(async () => { await db?.close(); await stagingDb?.close(); });

  beforeEach(async () => {
    vi.clearAllMocks();
    pushed.length = 0;
    mocks.query.mockImplementation(async (target: { projectRef?: string }, sql: string, args: unknown[] = []) => (await pick(target).query(sql, args)).rows);
    mocks.gate.mockResolvedValue({ kind: "member", memberId: PYRO });
    await db.exec("delete from public.team_announcements; delete from public.team_log; delete from public.messages; delete from public.push_subscriptions;");
    await db.exec(`delete from public.profiles where id <> '${PYRO}'; delete from auth.users where id <> '${PYRO}';`);
    for (const [id, email, name] of [[AMA, "ama@example.com", "Ama"], [KOFI, "kofi@example.com", "Kofi"], [ESI, "esi@example.com", "Esi"]]) {
      await addPerson(db, id, email, name);
      await db.query("insert into public.conversations (owner_id) values ($1) on conflict do nothing", [id]);
    }
  });

  it("counts live phones for each choice, leaving out ones that are gone", async () => {
    await addPhone(db, AMA, "iphone");
    await addPhone(db, AMA, "other");
    await addPhone(db, KOFI, "android");
    await addPhone(db, ESI, "android", undefined, true);
    expect(await loadReach(settings)).toEqual({ everyone: 3, iphone: 1, android: 1 });
    expect(await loadPeople(settings)).toEqual([
      { email: "ama@example.com", devices: 2 },
      { email: "esi@example.com", devices: 0 },
      { email: "kofi@example.com", devices: 1 },
      { email: "pyro@example.com", devices: 0 },
    ]);
  });

  it("sends to Android phones only: their notification, a card in their chat, a Sent row and a log line", async () => {
    await addPhone(db, AMA, "iphone");
    const kofiPhone = await addPhone(db, KOFI, "android");
    const result = await sendAnnouncement("live", { title: "Something new in Alfred", body: "Your MoMo payment texts can now log themselves.", audience: "android" }, { config, fetcher: accept });
    expect(result).toEqual({ ok: true, value: { people: 1, phones: 1, delivered: 1 } });
    expect(pushed).toEqual([kofiPhone]);

    const [card] = await chat(KOFI);
    expect(card).toMatchObject({ body: "Your MoMo payment texts can now log themselves.", meta: { teamAnnouncement: { title: "Something new in Alfred" } } });
    // Its intent keeps the new-message push from sending a second notification.
    expect(card.intent).toBe("announcement:team");
    expect(await chat(AMA)).toEqual([]);

    const [sent] = await loadSent(settings);
    expect(sent).toMatchObject({ title: "Something new in Alfred", audience: "android", emails: [], delivered: 1 });
    const log = (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, 'Pyro' as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l")).rows.map(logEntry);
    expect(log.map((entry) => entry && sentence(entry))).toEqual(["sent “Something new in Alfred” to Android phones"]);
  });

  it("puts Show me on the card only for one of the fixed pages", async () => {
    await addPhone(db, KOFI, "android");
    await sendAnnouncement("live", { title: "Automated logging", body: "Set it up once.", audience: "android", showMe: "automated-logging" }, { config, fetcher: accept });
    await sendAnnouncement("live", { title: "Just news", body: "Nothing to open.", audience: "android", showMe: "nothing" }, { config, fetcher: accept });
    const [withPage, plain] = await chat(KOFI);
    expect(withPage.meta).toEqual({ teamAnnouncement: { title: "Automated logging", showMe: "automated-logging" } });
    expect(plain.meta).toEqual({ teamAnnouncement: { title: "Just news" } });
    const stored = (await db.query<{ show_me: string | null }>("select show_me from public.team_announcements order by created_at")).rows.map((row) => row.show_me);
    expect(stored).toEqual(["automated-logging", null]);
    await expect(db.query("update public.team_announcements set show_me = 'https://elsewhere.example'")).rejects.toThrow();
  });

  it("sends to everyone: every live phone, and one card per person however many phones they have", async () => {
    await addPhone(db, AMA, "iphone");
    await addPhone(db, AMA, "other");
    await addPhone(db, KOFI, "android");
    const result = await sendAnnouncement("live", { title: "Weekly check-ins are back", body: "Hi.", audience: "everyone" }, { config, fetcher: accept });
    expect(result).toEqual({ ok: true, value: { people: 2, phones: 3, delivered: 3 } });
    expect(await chat(AMA)).toHaveLength(1);
    expect(await chat(KOFI)).toHaveLength(1);
    expect(await chat(ESI)).toEqual([]);
  });

  it("sends to the people chosen: their devices, and their chat even with no device", async () => {
    await addPhone(db, AMA, "iphone");
    await addPhone(db, KOFI, "android");
    const one = await sendAnnouncement("live", { title: "Hello", body: "Just for you.", audience: "person", emails: ["esi@example.com"] }, { config, fetcher: accept });
    expect(one).toEqual({ ok: true, value: { people: 1, phones: 0, delivered: 0 } });
    expect(await chat(ESI)).toHaveLength(1);
    const two = await sendAnnouncement("live", { title: "Hello", body: "Just for you two.", audience: "person", emails: ["ama@example.com", "esi@example.com"] }, { config, fetcher: accept });
    expect(two).toEqual({ ok: true, value: { people: 2, phones: 1, delivered: 1 } });
    expect(await chat(KOFI)).toEqual([]);
    expect((await loadSent(settings)).map((item) => item.emails)).toEqual([["ama@example.com", "esi@example.com"], ["esi@example.com"]]);
    const log = (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, 'Pyro' as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l order by l.created_at")).rows.map(logEntry);
    expect(log.map((entry) => entry && sentence(entry))).toEqual(["sent “Hello” to esi@example.com", "sent “Hello” to 2 people"]);
    expect(await sendAnnouncement("live", { title: "Hello", body: "Hi.", audience: "person", emails: ["ama@example.com", "nobody@example.com"] }, { config, fetcher: accept }))
      .toMatchObject({ ok: false, text: "There’s no account for nobody@example.com." });
    await expect(db.query("insert into public.team_announcements (title, body, audience, sent_by) values ('T', 'B', 'person', $1)", [PYRO])).rejects.toThrow();
  });

  it("reads a send to one person from before people could be chosen", async () => {
    await db.query("insert into public.team_announcements (title, body, audience, target_emails, sent_by) values ('Old', 'B', 'person', array['ama@example.com'], $1)", [PYRO]);
    expect((await loadSent(settings))[0].emails).toEqual(["ama@example.com"]);
    const old = logEntry({ id: "1", actor_id: PYRO, actor_name: "Pyro", kind: "announced", subject: "Old", detail: { audience: "person", delivered: 1, email: "ama@example.com" }, created_at: new Date() });
    expect(old && sentence(old)).toBe("sent “Old” to ama@example.com");
  });

  it("forgets a phone the push service says is gone, and counts only the pushes it took", async () => {
    const gone = await addPhone(db, AMA, "iphone");
    await addPhone(db, KOFI, "iphone");
    const fetcher = vi.fn(async (url: string | URL | Request) => new Response(null, { status: String(url) === gone ? 410 : 201 }));
    const result = await sendAnnouncement("live", { title: "T", body: "B", audience: "iphone" }, { config, fetcher });
    expect(result).toEqual({ ok: true, value: { people: 2, phones: 2, delivered: 1 } });
    expect(await loadReach(settings)).toMatchObject({ iphone: 1 });
  });

  it("stops starting pushes before the request would run out, keeping what went", async () => {
    for (let index = 0; index < 5; index++) await addPhone(db, AMA, "android");
    let now = 0;
    // Each push takes ten seconds of the budget; the ones not started by then are left.
    const fetcher = vi.fn(async () => { now += 10_000; return new Response(null, { status: 201 }); });
    const result = await sendAnnouncement("live", { title: "T", body: "B", audience: "android" }, { config, fetcher, concurrency: 1, clock: () => now });
    expect(fetcher.mock.calls.length).toBeLessThan(5);
    expect(now).toBeLessThanOrEqual(PUSH_BUDGET_MS);
    expect(result).toMatchObject({ ok: true, value: { phones: 5, delivered: fetcher.mock.calls.length } });
  });

  it("refuses when phone notifications aren't switched on, or nobody has a phone, and changes nothing", async () => {
    await addPhone(db, AMA, "iphone");
    expect(await sendAnnouncement("live", { title: "T", body: "B", audience: "everyone" }, { config: null, fetcher: accept }))
      .toMatchObject({ ok: false, text: "Phone notifications aren’t switched on here." });
    expect(await sendAnnouncement("live", { title: "T", body: "B", audience: "android" }, { config, fetcher: accept }))
      .toMatchObject({ ok: false, text: "No devices to send to yet." });
    expect(await loadSent(settings)).toEqual([]);
    expect(await chat(AMA)).toEqual([]);
  });

  it("does nothing for someone who isn't on the team", async () => {
    await addPhone(db, AMA, "iphone");
    mocks.gate.mockResolvedValue({ kind: "signed_out" });
    expect(await sendAnnouncement("live", { title: "T", body: "B", audience: "everyone" }, { config, fetcher: accept })).toMatchObject({ ok: false, reason: "not_member" });
    expect(accept).not.toHaveBeenCalled();
    expect(await loadSent(settings)).toEqual([]);
  });

  it("sends on staging when the page shows staging, logging it on live", async () => {
    vi.stubEnv("STAGING_SUPABASE_DB_PASSWORD", "pw");
    vi.stubEnv("STAGING_SUPABASE_SERVICE_ROLE_KEY", "key");
    try {
      await addPerson(stagingDb, AMA, "ama@example.com", "Ama");
      await stagingDb.query("insert into public.conversations (owner_id) values ($1) on conflict do nothing", [AMA]);
      await addPhone(stagingDb, AMA, "iphone");
      await addPhone(db, KOFI, "iphone");
      const result = await sendAnnouncement("staging", { title: "On staging", body: "B", audience: "iphone" }, { config, fetcher: accept });
      expect(result).toEqual({ ok: true, value: { people: 1, phones: 1, delivered: 1 } });
      expect(await loadSent(settings)).toEqual([]);
      expect((await stagingDb.query("select title from public.team_announcements")).rows).toEqual([{ title: "On staging" }]);
      expect((await db.query<{ detail: { source: string } }>("select detail from public.team_log")).rows[0].detail.source).toBe("staging");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe.skipIf(!hasPglite)("guessing the phone of subscriptions made before platform was kept", () => {
  it("calls an Apple subscription an iPhone, and a Google one Android, only with the person's own sign", async () => {
    const db = await migratedDatabase();
    try {
      for (const [id, email] of [[AMA, "ama@example.com"], [KOFI, "kofi@example.com"], [ESI, "esi@example.com"]]) await addPerson(db, id, email);
      const add = (owner: string, endpoint: string) => db.query(`insert into public.push_subscriptions (owner_id, endpoint_hash, subscription) values ($1, encode(sha256(convert_to($2::text, 'UTF8')), 'hex'), jsonb_build_object('endpoint', $2::text))`, [owner, endpoint]);
      await add(AMA, "https://web.push.apple.com/ama");
      await add(KOFI, "https://fcm.googleapis.com/fcm/send/kofi");
      await add(ESI, "https://web.push.apple.com/esi");
      await add(ESI, "https://fcm.googleapis.com/fcm/send/esi");
      // Ama's feedback came from an iPhone, Kofi's from an Android phone; Esi left no sign.
      await db.query("insert into public.feedback (owner_id, body, user_agent) values ($1, 'x', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)')", [AMA]);
      await db.query("insert into public.feedback (owner_id, body, user_agent) values ($1, 'x', 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0.0.0 Mobile Safari/537.36')", [KOFI]);
      await db.exec("update public.push_subscriptions set platform = 'other'");
      await db.exec(readFileSync("supabase/migrations/20261204130100_team_announcements.sql", "utf8"));
      const rows = (await db.query<{ endpoint: string; platform: string }>("select subscription->>'endpoint' as endpoint, platform from public.push_subscriptions order by 1")).rows;
      expect(Object.fromEntries(rows.map((row) => [row.endpoint, row.platform]))).toEqual({
        "https://fcm.googleapis.com/fcm/send/esi": "other",
        "https://fcm.googleapis.com/fcm/send/kofi": "android",
        "https://web.push.apple.com/ama": "iphone",
        "https://web.push.apple.com/esi": "other",
      });
    } finally {
      await db.close();
    }
  }, 120_000);
});

describe("the words on the page", () => {
  const reach = { everyone: 128, iphone: 52, android: 37 };
  it("says who and how many devices the choice reaches", () => {
    const ama = { email: "ama@example.com", devices: 2 }, esi = { email: "esi@example.com", devices: 0 };
    expect(reachLine("android", reach, [])).toBe("Reaches 37 Android phones");
    expect(reachLine("iphone", { ...reach, iphone: 1 }, [])).toBe("Reaches 1 iPhone");
    expect(reachLine("everyone", reach, [])).toBe("Reaches 128 devices");
    expect(reachLine("person", reach, [])).toBe("Reaches no one yet");
    expect(reachLine("person", reach, [ama])).toBe("Reaches their 2 devices");
    expect(reachLine("person", reach, [esi])).toBe("No device yet. It goes to their chat.");
    expect(reachLine("person", reach, [ama, esi])).toBe("Reaches 2 people · 2 devices");
    expect(reachLine("person", reach, [esi, { ...esi, email: "kofi@example.com" }])).toBe("Reaches 2 people, in their chat");
    expect(deviceCount(1_280)).toBe("1,280 devices");
  });

  it("dates a Sent row like the design: the time today, the day before that", () => {
    const now = new Date("2026-12-04T15:00:00Z");
    expect(sentWhen("2026-12-04T09:12:00Z", now)).toBe("Today, 9:12 AM");
    expect(sentWhen("2026-11-28T09:12:00Z", now)).toBe("28 Nov");
  });
});
