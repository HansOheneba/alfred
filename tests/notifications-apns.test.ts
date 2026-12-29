import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createServer, type Http2Server, type ServerHttp2Session } from "node:http2";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseSettings } from "@/lib/config";

const mocks = vi.hoisted(() => ({ query: vi.fn(), owner: vi.fn(), ports: {} as Record<string, number> }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/web/api", () => ({ requireOwner: mocks.owner }));
vi.mock("node:http2", async (original) => {
  const real = await original<typeof import("node:http2")>();
  return { ...real, connect: (host: string) => real.connect(`http://127.0.0.1:${mocks.ports[host]}`) };
});

import { DELETE, POST } from "@/app/api/notifications/phone/route";
import { apnsConfiguration, type AppPhone } from "@/lib/notifications/apns";
import { deliverBadgeNews } from "@/lib/notifications/badges";
import { budgetAlertPayload, notificationPayload, sendBudgetAlertPush, sendCheckinPush, sendWebPush, type PushSubscriptionRecord } from "@/lib/notifications/push";
import { drainOwnerNotifications } from "@/lib/notifications/service";
import { createNotificationStore } from "@/lib/notifications/store";
import { deliverBudgetAlerts } from "@/lib/reminders/budget-alerts";
import { deliverCheckins, type CheckinSenders } from "@/lib/reminders/checkin-delivery";

type Seen = { host: "production" | "sandbox"; token: string; headers: Record<string, string>; payload: { aps: { alert: { title: string; body: string } }; body: { kind: string; path: string } } };
type Reply = { status: number; reason?: string } | "drop";

const HOSTS = { production: "https://api.push.apple.com", sandbox: "https://api.sandbox.push.apple.com" } as const;
const TOKEN = "ab".repeat(32), PAYMENT = "5b0a7c1e-2f43-4d7a-9c10-0000000000b1";
const web = { publicKey: "p", privateKey: "k", subject: "mailto:alfred@example.invalid" };
const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const seen: Seen[] = [];
const servers: Http2Server[] = [];
const sessions = new Set<ServerHttp2Session>();
let reply: (host: Seen["host"], token: string) => Reply;

const phone = (token = TOKEN, environment: "production" | "sandbox" = "production") => ({ apns: { token, environment } }) as AppPhone & PushSubscriptionRecord;

beforeAll(async () => {
  for (const host of ["production", "sandbox"] as const) {
    const server = createServer();
    server.on("session", (session) => { sessions.add(session); session.on("close", () => sessions.delete(session)); });
    server.on("stream", (stream, headers) => {
      let text = "";
      stream.on("error", () => undefined);
      stream.on("data", (chunk) => { text += chunk; });
      stream.on("end", () => {
        const token = String(headers[":path"]).replace("/3/device/", "");
        seen.push({ host, token, headers: headers as Record<string, string>, payload: JSON.parse(text) });
        const answer = reply(host, token);
        if (answer === "drop") return stream.close(2);
        stream.respond({ ":status": answer.status });
        stream.end(answer.reason ? JSON.stringify({ reason: answer.reason }) : "");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    mocks.ports[HOSTS[host]] = (server.address() as AddressInfo).port;
    servers.push(server);
  }
});
beforeEach(() => {
  vi.unstubAllEnvs();
  seen.length = 0;
  reply = () => ({ status: 200 });
  vi.stubEnv("APNS_KEY_ID", "KEYFIXTURE");
  vi.stubEnv("APNS_TEAM_ID", "TEAMFIXTUR");
  vi.stubEnv("APNS_PRIVATE_KEY", keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"));
  vi.stubEnv("ALFRED_PUSH_DELIVERY_ENABLED", "true");
});
afterAll(() => {
  for (const session of sessions) session.destroy();
  for (const server of servers) server.close();
});

describe("sending to an iPhone through Apple", () => {
  it("signs in with the key and sends the same words the web shows", async () => {
    const response = await sendWebPush(phone(), web, "payment", undefined, PAYMENT, { amount: "20", currency: "GHS", direction: "out" });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    const [{ host, token, headers, payload }] = seen;
    const shown = notificationPayload("payment", PAYMENT, { amount: "20", currency: "GHS", direction: "out" }).notification;
    expect([host, token]).toEqual(["production", TOKEN]);
    expect(payload.aps.alert).toEqual({ title: shown.title, body: shown.body });
    expect(payload.body).toEqual({ kind: "payment", path: `/activity?payment=${PAYMENT}` });
    expect(headers).toMatchObject({ "apns-topic": "com.designtechie.alfred", "apns-push-type": "alert", "apns-collapse-id": `alfred-payment-${PAYMENT}` });
    const [head, claims, signature] = headers.authorization.replace("bearer ", "").split(".");
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEYFIXTURE" });
    const { iss, iat } = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(iss).toBe("TEAMFIXTUR");
    expect(Date.now() / 1000 - iat).toBeLessThan(1_801);
    expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key: keys.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("hides a message's text unless previews are on, as the web does", async () => {
    await sendWebPush(phone(), web, "message", undefined, undefined, undefined, { id: PAYMENT });
    expect(seen[0].payload.aps.alert).toEqual({ title: "New message", body: "Alfred sent you a message. Open Chat to read it." });
  });

  it("sends a budget alert with the web's words and tab", async () => {
    await sendBudgetAlertPush(phone(), web, "You've used 84% of your Food budget this month.", "abc123");
    expect(seen[0].payload.aps.alert.body).toBe(budgetAlertPayload("You've used 84% of your Food budget this month.", "abc123").notification.body);
    expect(seen[0].payload.body.path).toBe("/budgets");
  });

  it("sends nothing without a whole, usable key", async () => {
    for (const [name, value] of [["APNS_KEY_ID", ""], ["APNS_TEAM_ID", ""], ["APNS_PRIVATE_KEY", ""], ["APNS_PRIVATE_KEY", "not a key"]]) {
      vi.stubEnv(name, value);
      expect(apnsConfiguration()).toBeNull();
      expect((await sendCheckinPush(phone(), web, "Anything to log?")).ok).toBe(false);
    }
    expect(seen).toEqual([]);
  });

  it("finds a phone registered under the wrong Apple server", async () => {
    reply = (host) => (host === "sandbox" ? { status: 200 } : { status: 400, reason: "BadDeviceToken" });
    expect((await sendCheckinPush(phone(), web, "Anything to log?")).status).toBe(200);
    reply = (host) => (host === "production" ? { status: 200 } : { status: 400, reason: "BadDeviceToken" });
    expect((await sendCheckinPush(phone(TOKEN, "sandbox"), web, "Anything to log?")).status).toBe(200);
    expect(seen.map((item) => item.host)).toEqual(["production", "sandbox", "sandbox", "production"]);
  });

  it("calls a token dead only when Apple is sure", async () => {
    reply = () => ({ status: 410, reason: "Unregistered" });
    expect((await sendCheckinPush(phone(), web, "Hi")).status).toBe(410);
    reply = () => ({ status: 400, reason: "BadDeviceToken" });
    expect((await sendCheckinPush(phone(), web, "Hi")).status).toBe(410);
    reply = (host) => (host === "production" ? { status: 400, reason: "BadDeviceToken" } : { status: 403, reason: "BadEnvironmentKeyIdInToken" });
    expect((await sendCheckinPush(phone(), web, "Hi")).status).toBe(403);
    reply = () => ({ status: 403, reason: "InvalidProviderToken" });
    expect((await sendCheckinPush(phone(), web, "Hi")).status).toBe(403);
  });

  it("doesn't send again when Apple's answer is lost", async () => {
    reply = () => "drop";
    expect((await sendCheckinPush(phone(), web, "Hi")).ok).toBe(true);
    await expect(sendWebPush(phone(), web, "bill")).rejects.toMatchObject({ stage: "connection" });
  });
});

describe("phones and repeated dispatch on a synthetic PostgreSQL", () => {
  const AMA = "00000000-0000-4000-8000-0000000000e5", KOFI = "00000000-0000-4000-8000-0000000000e6";
  const INSTALL = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
  const settings = {} as SupabaseSettings;
  const senders: CheckinSenders = { telegram: null, push: { config: web } };
  const store = () => createNotificationStore(settings);
  const phones = async () => (await db.query<{ owner_id: string; install_id: string | null; subscription: { apns?: { token: string } } }>("select owner_id::text, install_id::text, subscription from public.push_subscriptions order by created_at")).rows;
  const addBrowser = (platform: string, endpoint = "https://web.push.apple.com/synthetic") => db.query(
    "insert into public.push_subscriptions(owner_id,endpoint_hash,subscription,platform) values($1::uuid,$2,$3::jsonb,$4)",
    [AMA, createHash("sha256").update(endpoint).digest("hex"), JSON.stringify({ endpoint, keys: { p256dh: "p", auth: "a" } }), platform]);
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(name, directory), "utf8"));
  }, 60_000);
  beforeEach(async () => {
    mocks.query.mockImplementation(async (_: unknown, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
    mocks.owner.mockResolvedValue({ profile: { profileId: AMA }, settings: { supabase: settings } });
    await db.exec("delete from public.transactions; delete from public.budgets; delete from auth.users;");
    await db.query("insert into auth.users(id,email) values($1::uuid,'ama.mensah@example.com'),($2::uuid,'kofi.mensah@example.com')", [AMA, KOFI]);
    await db.query("update public.profiles set preferred_name='Ama', timezone='Africa/Accra', currency='GHS'");
  });
  afterAll(async () => { await db.close(); });

  it("keeps one row for each copy of the app when Apple changes its token", async () => {
    const id = await store().savePhone(AMA, INSTALL, phone());
    expect(await store().savePhone(AMA, INSTALL, phone("cd".repeat(32)))).toBe(id);
    expect(await phones()).toMatchObject([{ owner_id: AMA, install_id: INSTALL, subscription: { apns: { token: "cd".repeat(32) } } }]);
  });

  it("gives the phone to whoever signed in last", async () => {
    await store().savePhone(AMA, INSTALL, phone());
    await store().savePhone(KOFI, INSTALL, phone());
    expect(await phones()).toMatchObject([{ owner_id: KOFI }]);
    await store().savePhone(AMA, OTHER, phone());
    expect(await phones()).toMatchObject([{ owner_id: AMA, install_id: OTHER }]);
    await store().forgetPhone(KOFI, OTHER);
    expect(await phones()).toHaveLength(1);
    await store().forgetPhone(AMA, OTHER);
    expect(await phones()).toEqual([]);
  });

  it("replaces Alfred's home screen web app on the iPhone, and leaves the computer alone", async () => {
    await addBrowser("iphone");
    await addBrowser("other", "https://web.push.apple.com/computer");
    await store().savePhone(AMA, INSTALL, phone());
    expect((await phones()).map((row) => row.install_id)).toEqual([null, INSTALL]);
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const subscription = { endpoint: "https://web.push.apple.com/again", keys: { p256dh: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") } };
    await expect(store().subscribe(AMA, subscription, "iphone")).rejects.toThrow();
    await expect(store().subscribe(AMA, subscription, "other")).resolves.toEqual(expect.any(String));
  });

  it("registers a new phone past five browsers", async () => {
    for (let i = 0; i < 5; i++) await addBrowser("other", `https://web.push.apple.com/${i}`);
    await expect(store().savePhone(AMA, INSTALL, phone())).resolves.toEqual(expect.any(String));
  });

  it("sends each check-in once however often dispatch runs, and drops a dead phone", async () => {
    await db.query("update public.reminder_preferences set morning_enabled=true, commute_enabled=true, evening_enabled=true, morning_minute=480 where owner_id=$1::uuid", [AMA]);
    await store().savePhone(AMA, INSTALL, phone());
    const at = (time: string) => new Date(`2026-11-29T${time}:00Z`);
    expect(await deliverCheckins({ settings, now: at("08:01"), senders })).toEqual({ sent: 1 });
    expect(await deliverCheckins({ settings, now: at("08:02"), senders })).toEqual({ sent: 0 });
    expect(seen).toHaveLength(1);
    expect(seen[0].payload.body).toEqual({ kind: "checkin", path: "/chat?checkin=open" });
    reply = () => ({ status: 410, reason: "Unregistered" });
    await deliverCheckins({ settings, now: new Date("2026-11-30T08:01:00Z"), senders });
    expect(await phones()).toEqual([]);
  });

  it("sends each budget alert once", async () => {
    await store().savePhone(AMA, INSTALL, phone());
    await db.query(`insert into public.budgets(budget_id,user_id,owner_id,period,category,amount,currency,created_at,updated_at)
      values('food-nov',$1::text,$1::uuid,'2026-11','Food',500,'GHS','2026-11-15T09:00:00Z','2026-11-15T09:00:00Z')`, [AMA]);
    await db.query(`insert into public.transactions(transaction_id,user_id,owner_id,type,amount,currency,category,description,transaction_date,source_update_id,status,created_at,updated_at)
      values(gen_random_uuid(),$1::text,$1::uuid,'expense',420,'GHS','Food','Chop Bar','2026-11-20','apns-test','active',now(),now())`, [AMA]);
    for (const time of ["10:00", "10:01"]) await deliverBudgetAlerts({ settings, now: new Date(`2026-11-29T${time}:00Z`), senders });
    expect(seen.map((item) => item.payload.aps.alert)).toEqual([{ title: "Budget", body: "You've used 84% of your Food budget this month. GH₵80.00 left." }]);
  });

  it("sends a queued reminder once", async () => {
    await store().savePhone(AMA, INSTALL, phone());
    await store().update(AMA, { weeklyOverview: true });
    const now = new Date("2026-11-29T18:05:00Z");
    await db.query("insert into public.bank_messages(owner_id,channel,kind,status,amount,direction,source,text_hash,raw,occurred_at,created_at) values($1::uuid,'shortcut','payment','recorded',10,'out','momo','fixture','Synthetic alert',$2::timestamptz,$2::timestamptz)", [AMA, now.toISOString()]);
    const enqueue = () => store().enqueueScheduled(AMA, "weekly", "weekly:2026-11-29", null, "2026-11-29");
    expect([await enqueue(), await enqueue()]).toEqual([1, 0]);
    await db.query("update public.notification_deliveries set next_attempt_at=$1::timestamptz", [now.toISOString()]);
    const drain = () => drainOwnerNotifications(settings, AMA, { now, configuration: web, recoveryReady: true, timeZone: "Africa/Accra" });
    expect((await drain()).accepted).toBe(1);
    expect((await drain()).attempted).toBe(0);
    expect(seen).toHaveLength(1);
  });

  describe("badge news", () => {
    const badge = async (minutesAgo = 3, name: string | null = "first_week") => {
      await db.query(`insert into public.conversations(owner_id) values($1::uuid) on conflict do nothing`, [AMA]);
      await db.query(`insert into public.messages(conversation_id,owner_id,channel,role,body,intent,meta,created_at)
        select c.id,c.owner_id,'web','assistant','Weekly goal reached.','milestone:goal',$2::jsonb,now()-make_interval(mins=>$3::int) from public.conversations c where c.owner_id=$1::uuid`,
        [AMA, JSON.stringify({ milestone: { kind: "goal", badge: name, title: "Weekly goal reached", sub: "You earned your first badge: First Week.", streak: 1 } }), minutesAgo]);
    };
    const deliver = () => deliverBadgeNews({ settings, now: new Date() });
    beforeEach(async () => {
      await store().savePhone(AMA, INSTALL, phone());
      await db.exec("update public.push_subscriptions set created_at=now()-interval '1 day'");
    });

    it("tells the phone once", async () => {
      await badge();
      expect([await deliver(), await deliver()]).toEqual([{ sent: 1 }, { sent: 0 }]);
      expect(seen[0].payload).toMatchObject({ aps: { alert: { title: "New badge", body: "You earned your first badge: First Week." } }, body: { path: "/dashboard" } });
    });

    it("stays quiet when Milestones is off, there's no badge, it's been read, or message notifications cover it", async () => {
      await badge(3, null);
      expect(await deliver()).toEqual({ sent: 0 });
      await badge();
      await db.query("update public.reminder_preferences set milestones=false where owner_id=$1::uuid", [AMA]);
      expect(await deliver()).toEqual({ sent: 0 });
      await db.query("update public.reminder_preferences set milestones=true where owner_id=$1::uuid", [AMA]);
      await db.query("insert into public.chat_message_notification_preferences(owner_id,message_push) values($1::uuid,true)", [AMA]);
      expect(await deliver()).toEqual({ sent: 0 });
      await db.exec("delete from public.chat_message_notification_preferences");
      await db.query("insert into public.chat_message_read_state(owner_id,read_created_at) values($1::uuid,now())", [AMA]);
      expect(await deliver()).toEqual({ sent: 0 });
      await db.exec("delete from public.chat_message_read_state");
      expect(await deliver()).toEqual({ sent: 1 });
    });

    it("tries again after Apple is down, and drops a dead phone", async () => {
      await badge();
      reply = () => ({ status: 503, reason: "ServiceUnavailable" });
      expect(await deliver()).toEqual({ sent: 0 });
      reply = () => ({ status: 410, reason: "Unregistered" });
      expect(await deliver()).toEqual({ sent: 0 });
      expect(await phones()).toEqual([]);
    });
  });

  describe("the app's own route", () => {
    const call = (method: string, body: unknown, headers: Record<string, string> = {}) => new Request("https://alfred.example/api/notifications/phone", {
      method, headers: { authorization: "Bearer fixture", "content-type": "application/json", "x-alfred-owner": AMA, ...headers }, body: JSON.stringify(body) });
    const body = { installId: INSTALL, token: TOKEN.toUpperCase(), environment: "production" };

    it("registers and removes this phone for the signed-in person", async () => {
      expect((await POST(call("POST", body))).status).toBe(200);
      expect(await phones()).toMatchObject([{ owner_id: AMA, subscription: { apns: { token: TOKEN } } }]);
      expect((await DELETE(call("DELETE", { installId: INSTALL }))).status).toBe(200);
      expect(await phones()).toEqual([]);
    });

    it("refuses other sites, a changed account, a bad token, and a server with no key", async () => {
      expect((await POST(call("POST", body, { authorization: "", origin: "https://evil.example" }))).status).toBe(403);
      expect((await POST(call("POST", body, { "x-alfred-owner": KOFI }))).status).toBe(409);
      expect((await POST(call("POST", { ...body, token: "../../x" }))).status).toBe(400);
      vi.stubEnv("APNS_KEY_ID", "");
      expect((await POST(call("POST", body))).status).toBe(503);
      expect(await phones()).toEqual([]);
    });
  });
});
