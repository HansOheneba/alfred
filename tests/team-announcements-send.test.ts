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
import { deviceCount, emailCount } from "@/lib/backoffice/audience";
import { loadNewsEmails, saveNewsEmails, stopNewsEmails } from "@/lib/email/news";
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
  const resend = { apiKey: "re_synthetic", from: "Alfred <alfred@example.com>" };
  type Mailed = { from: string; to: string[]; subject: string; html: string; text: string; headers: Record<string, string> };
  const mail = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response("{}", { status: 200 }));
  const mailed = () => mail.mock.calls.flatMap(([, init]) => JSON.parse(String(init?.body)) as Mailed[]);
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
    await db.exec("delete from public.team_announcements; delete from public.team_log; delete from public.messages; delete from public.push_subscriptions; delete from public.email_preferences;");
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
    await db.query("insert into public.email_preferences (owner_id, news) values ($1, false)", [PYRO]);
    expect(await loadReach(settings)).toEqual({ devices: { everyone: 3, iphone: 1, android: 1 }, emails: { everyone: 3, iphone: 1, android: 1 } });
    expect(await loadPeople(settings)).toEqual([
      { email: "ama@example.com", devices: 2, news: true },
      { email: "esi@example.com", devices: 0, news: true },
      { email: "kofi@example.com", devices: 1, news: true },
      { email: "pyro@example.com", devices: 0, news: false },
    ]);
  });

  it("sends to Android phones only: their notification, a card in their chat, a Sent row and a log line", async () => {
    await addPhone(db, AMA, "iphone");
    const kofiPhone = await addPhone(db, KOFI, "android");
    const result = await sendAnnouncement("live", { channel: "app", title: "Something new in Alfred", body: "Your MoMo payment texts can now log themselves.", audience: "android" }, { config, fetcher: accept });
    expect(result).toEqual({ ok: true, value: { people: 1, phones: 1, delivered: 1, emailed: 0 } });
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

  it("emails everyone who hasn't turned news emails off, each with their own stop link, and nothing in app", async () => {
    await addPhone(db, KOFI, "android");
    await saveNewsEmails(settings, ESI, false);
    const result = await sendAnnouncement("live", { channel: "email", title: "Automated logging", body: "Set it up once.", audience: "everyone" }, { resend, emailFetch: mail, fetcher: accept });
    expect(result).toEqual({ ok: true, value: { people: 0, phones: 0, delivered: 0, emailed: 3 } });
    expect(pushed).toEqual([]);
    expect(await chat(KOFI)).toEqual([]);
    const sent = mailed();
    expect(sent.map((email) => email.to[0])).toEqual(["ama@example.com", "kofi@example.com", "pyro@example.com"]);
    const tokens = (await db.query<{ owner_id: string; stop_token: string }>("select owner_id::text, stop_token::text from public.email_preferences")).rows;
    const kofi = tokens.find((row) => row.owner_id === KOFI)!.stop_token;
    const kofiEmail = sent.find((email) => email.to[0] === "kofi@example.com")!;
    expect(kofiEmail).toMatchObject({ from: "Alfred <alfred@example.com>", subject: "Automated logging" });
    expect(kofiEmail.html).toContain(`https://app.alfred.designtechie.com/email/stop?t=${kofi}`);
    expect(kofiEmail.html).toContain("Stop these emails");
    expect(kofiEmail.text).toContain("Set it up once.");
    expect(kofiEmail.headers).toEqual({ "List-Unsubscribe": `<https://app.alfred.designtechie.com/api/email/stop?t=${kofi}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(sent.filter((email) => email.html.includes(kofi))).toHaveLength(1);
    expect((await loadSent(settings))[0]).toMatchObject({ channel: "email", emailed: 3, delivered: 0 });
    const log = (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, 'Pyro' as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l")).rows.map(logEntry);
    expect(log.map((entry) => entry && sentence(entry))).toEqual(["emailed “Automated logging” to everyone"]);
  });

  it("sends both ways: the card and notification, and the email", async () => {
    const kofiPhone = await addPhone(db, KOFI, "android");
    await addPhone(db, AMA, "iphone");
    const result = await sendAnnouncement("live", { channel: "both", title: "News", body: "Hi.", audience: "android" }, { config, fetcher: accept, resend, emailFetch: mail });
    expect(result).toEqual({ ok: true, value: { people: 1, phones: 1, delivered: 1, emailed: 1 } });
    expect(pushed).toEqual([kofiPhone]);
    expect(await chat(KOFI)).toHaveLength(1);
    expect(mailed().map((email) => email.to[0])).toEqual(["kofi@example.com"]);
    const log = (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, 'Pyro' as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l")).rows.map(logEntry);
    expect(log.map((entry) => entry && sentence(entry))).toEqual(["sent “News” to Android phones, in app and by email"]);
  });

  it("goes to 100 emails a request, and counts only the batches Resend took", async () => {
    for (let index = 0; index < 101; index++) {
      const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      await addPerson(db, id, `person${index}@example.com`);
    }
    const flaky = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => new Response(null, { status: (JSON.parse(String(init?.body)) as unknown[]).length === 100 ? 200 : 500 }));
    const result = await sendAnnouncement("live", { channel: "email", title: "T", body: "B", audience: "everyone" }, { resend, emailFetch: flaky });
    expect(flaky.mock.calls.map(([, init]) => (JSON.parse(String(init?.body)) as unknown[]).length)).toEqual([100, 5]);
    expect(result).toMatchObject({ ok: true, value: { emailed: 100 } });
  });

  it("stops news emails from the link, without signing in, and the next send skips them", async () => {
    await sendAnnouncement("live", { channel: "email", title: "T", body: "B", audience: "person", emails: ["ama@example.com"] }, { resend, emailFetch: mail });
    const token = (await db.query<{ stop_token: string }>("select stop_token::text from public.email_preferences where owner_id = $1", [AMA])).rows[0].stop_token;
    expect(await stopNewsEmails(settings, "00000000-0000-4000-8000-00000000ffff")).toBe(false);
    expect(await stopNewsEmails(settings, "not-a-token")).toBe(false);
    expect(await stopNewsEmails(settings, token)).toBe(true);
    expect(await loadNewsEmails(settings, AMA)).toBe(false);
    expect(await sendAnnouncement("live", { channel: "email", title: "T", body: "B", audience: "person", emails: ["ama@example.com"] }, { resend, emailFetch: mail }))
      .toMatchObject({ ok: false, text: "No one to email yet." });
    await saveNewsEmails(settings, AMA, true);
    expect(await loadNewsEmails(settings, AMA)).toBe(true);
  });

  it("refuses to email when email isn't set up here, and changes nothing", async () => {
    expect(await sendAnnouncement("live", { channel: "email", title: "T", body: "B", audience: "everyone" }, { resend: null, emailFetch: mail }))
      .toMatchObject({ ok: false, text: "Email isn’t set up here." });
    expect(mail).not.toHaveBeenCalled();
    expect(await loadSent(settings)).toEqual([]);
  });

  it("sends to everyone: every live phone, and one card in every chat, phone or not", async () => {
    await addPhone(db, AMA, "iphone");
    await addPhone(db, AMA, "other");
    await addPhone(db, KOFI, "android");
    const result = await sendAnnouncement("live", { channel: "app", title: "Weekly check-ins are back", body: "Hi.", audience: "everyone" }, { config, fetcher: accept });
    expect(result).toEqual({ ok: true, value: { people: 4, phones: 3, delivered: 3, emailed: 0 } });
    expect(await chat(AMA)).toHaveLength(1);
    expect(await chat(KOFI)).toHaveLength(1);
    expect(await chat(ESI)).toHaveLength(1);
  });

  it("sends to everyone's chat when nobody has a phone yet", async () => {
    const result = await sendAnnouncement("live", { channel: "app", title: "Hello", body: "Hi.", audience: "everyone" }, { config, fetcher: accept });
    expect(result).toEqual({ ok: true, value: { people: 4, phones: 0, delivered: 0, emailed: 0 } });
    expect(await chat(ESI)).toHaveLength(1);
  });

  it("sends to the people chosen: their devices, and their chat even with no device", async () => {
    await addPhone(db, AMA, "iphone");
    await addPhone(db, KOFI, "android");
    const one = await sendAnnouncement("live", { channel: "app", title: "Hello", body: "Just for you.", audience: "person", emails: ["esi@example.com"] }, { config, fetcher: accept });
    expect(one).toEqual({ ok: true, value: { people: 1, phones: 0, delivered: 0, emailed: 0 } });
    expect(await chat(ESI)).toHaveLength(1);
    const two = await sendAnnouncement("live", { channel: "app", title: "Hello", body: "Just for you two.", audience: "person", emails: ["ama@example.com", "esi@example.com"] }, { config, fetcher: accept });
    expect(two).toEqual({ ok: true, value: { people: 2, phones: 1, delivered: 1, emailed: 0 } });
    expect(await chat(KOFI)).toEqual([]);
    expect((await loadSent(settings)).map((item) => item.emails)).toEqual([["ama@example.com", "esi@example.com"], ["esi@example.com"]]);
    const log = (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, 'Pyro' as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l order by l.created_at")).rows.map(logEntry);
    expect(log.map((entry) => entry && sentence(entry))).toEqual(["sent “Hello” to esi@example.com", "sent “Hello” to 2 people"]);
    expect(await sendAnnouncement("live", { channel: "app", title: "Hello", body: "Hi.", audience: "person", emails: ["ama@example.com", "nobody@example.com"] }, { config, fetcher: accept }))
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
    const result = await sendAnnouncement("live", { channel: "app", title: "T", body: "B", audience: "iphone" }, { config, fetcher });
    expect(result).toEqual({ ok: true, value: { people: 2, phones: 2, delivered: 1, emailed: 0 } });
    expect((await loadReach(settings)).devices).toMatchObject({ iphone: 1 });
  });

  it("stops starting pushes before the request would run out, keeping what went", async () => {
    for (let index = 0; index < 5; index++) await addPhone(db, AMA, "android");
    let now = 0;
    // Each push takes ten seconds of the budget; the ones not started by then are left.
    const fetcher = vi.fn(async () => { now += 10_000; return new Response(null, { status: 201 }); });
    const result = await sendAnnouncement("live", { channel: "app", title: "T", body: "B", audience: "android" }, { config, fetcher, concurrency: 1, clock: () => now });
    expect(fetcher.mock.calls.length).toBeLessThan(5);
    expect(now).toBeLessThanOrEqual(PUSH_BUDGET_MS);
    expect(result).toMatchObject({ ok: true, value: { phones: 5, delivered: fetcher.mock.calls.length } });
  });

  it("refuses when phone notifications aren't switched on, or nobody has a phone, and changes nothing", async () => {
    await addPhone(db, AMA, "iphone");
    expect(await sendAnnouncement("live", { channel: "app", title: "T", body: "B", audience: "everyone" }, { config: null, fetcher: accept }))
      .toMatchObject({ ok: false, text: "Phone notifications aren’t switched on here." });
    expect(await sendAnnouncement("live", { channel: "app", title: "T", body: "B", audience: "android" }, { config, fetcher: accept }))
      .toMatchObject({ ok: false, text: "No devices to send to yet." });
    expect(await loadSent(settings)).toEqual([]);
    expect(await chat(AMA)).toEqual([]);
  });

  it("does nothing for someone who isn't on the team", async () => {
    await addPhone(db, AMA, "iphone");
    mocks.gate.mockResolvedValue({ kind: "signed_out" });
    expect(await sendAnnouncement("live", { channel: "app", title: "T", body: "B", audience: "everyone" }, { config, fetcher: accept })).toMatchObject({ ok: false, reason: "not_member" });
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
      const result = await sendAnnouncement("staging", { channel: "app", title: "On staging", body: "B", audience: "iphone" }, { config, fetcher: accept });
      expect(result).toEqual({ ok: true, value: { people: 1, phones: 1, delivered: 1, emailed: 0 } });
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
  const reach = { devices: { everyone: 128, iphone: 52, android: 37 }, emails: { everyone: 140, iphone: 50, android: 36 } };
  it("says who and how many devices and emails the choice reaches", () => {
    const ama = { email: "ama@example.com", devices: 2, news: true }, esi = { email: "esi@example.com", devices: 0, news: false };
    expect(reachLine("android", "app", reach, [])).toBe("Reaches 37 Android phones");
    expect(reachLine("iphone", "app", { ...reach, devices: { ...reach.devices, iphone: 1 } }, [])).toBe("Reaches 1 iPhone");
    expect(reachLine("everyone", "app", reach, [])).toBe("Reaches 128 devices");
    expect(reachLine("everyone", "email", reach, [])).toBe("Reaches 140 emails");
    expect(reachLine("android", "both", reach, [])).toBe("Reaches 37 Android phones · 36 emails");
    expect(reachLine("person", "app", reach, [])).toBe("Reaches no one yet");
    expect(reachLine("person", "app", reach, [ama])).toBe("Reaches them · 2 devices");
    expect(reachLine("person", "app", reach, [esi])).toBe("No device yet. It goes to their chat.");
    expect(reachLine("person", "app", reach, [ama, esi])).toBe("Reaches 2 people · 2 devices");
    expect(reachLine("person", "app", reach, [esi, { ...esi, email: "kofi@example.com" }])).toBe("Reaches 2 people, in their chat");
    expect(reachLine("person", "email", reach, [ama, esi])).toBe("Reaches 2 people · 1 email");
    expect(reachLine("person", "both", reach, [ama])).toBe("Reaches them · 2 devices · 1 email");
    expect(deviceCount(1_280)).toBe("1,280 devices");
    expect(emailCount(1)).toBe("1 email");
  });

  it("dates a Sent row like the design: the time today, the day before that", () => {
    const now = new Date("2026-12-04T15:00:00Z");
    expect(sentWhen("2026-12-04T09:12:00Z", now)).toBe("Today, 9:12 AM");
    expect(sentWhen("2026-11-28T09:12:00Z", now)).toBe("28 Nov");
  });
});
