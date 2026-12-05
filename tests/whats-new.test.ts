import { createECDH, generateKeyPairSync, randomBytes } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), gate: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ projectRef: "jcenaxceqynywmottkxu", host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { TeamAnnouncementCard } from "@/app/chat/team-announcement-card";
import { whatsNewGroups } from "@/app/settings/settings-screen";
import { whatsNewReach } from "@/app/team/announcements/whats-new-form";
import { teamAnnouncementNote } from "@/lib/accounts/messages";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { loadWhatsNew } from "@/lib/accounts/whats-new";
import { loadSent, sendAnnouncement } from "@/lib/backoffice/announcements";
import { logEntry, sentence, type TeamLogRow } from "@/lib/backoffice/team-log";
import { historyBody } from "@/lib/finance/context";
import type { PushConfiguration } from "@/lib/notifications/push";
import { readUpdates, updatesHeadline, updatesText, WHATS_NEW_TITLE, type Update } from "@/lib/whats-new";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

// Synthetic people and phones; nothing here reaches a real account, push service or inbox.
const PYRO = "00000000-0000-4000-8000-0000000000b1";
const AMA = "00000000-0000-4000-8000-0000000000e1";
const KOFI = "00000000-0000-4000-8000-0000000000e2";
const settings = { projectRef: "jcenaxceqynywmottkxu", host: "db.example" } as never;

const UPDATES: Update[] = [
  { icon: "chat", heading: "Automated logging", line: "Payment texts log themselves on iPhone." },
  { icon: "budgets", heading: "Budget alerts", line: "A nudge at 80% and when you go over." },
  { icon: "bolt", heading: "Faster chat", line: "" },
];

function vapid(): PushConfiguration {
  const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  return { publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url"), privateKey: jwk.d!, subject: "mailto:synthetic@example.invalid" };
}
async function addPhone(db: Database, owner: string) {
  const endpoint = `https://fcm.googleapis.com/synthetic-${owner}`;
  const client = createECDH("prime256v1"); client.generateKeys();
  const subscription = { endpoint, expirationTime: null, keys: { p256dh: client.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
  await db.query(`insert into public.push_subscriptions (owner_id, endpoint_hash, subscription, platform)
    values ($1, encode(sha256(convert_to($2::text, 'UTF8')), 'hex'), $3::jsonb, 'android')`, [owner, endpoint, JSON.stringify(subscription)]);
}

describe.skipIf(!hasPglite)("posting a What's new from the back office", () => {
  let db: Database;
  const config = vapid();
  const resend = { apiKey: "re_synthetic", from: "Alfred <alfred@example.com>" };
  const mail = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response("{}", { status: 200 }));
  const accept = vi.fn(async () => new Response(null, { status: 201 }));

  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, PYRO, "pyro@example.com", "Pyro");
    await db.query("insert into public.team_members (profile_id) values ($1)", [PYRO]);
    for (const [id, email, name] of [[AMA, "ama@example.com", "Ama"], [KOFI, "kofi@example.com", "Kofi"]]) {
      await addPerson(db, id, email, name);
      await db.query("insert into public.conversations (owner_id) values ($1) on conflict do nothing", [id]);
    }
    await addPhone(db, AMA);
  }, 120_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.query.mockImplementation(async (_target: unknown, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows);
    mocks.gate.mockResolvedValue({ kind: "member", memberId: PYRO });
    await db.exec("delete from public.team_announcements; delete from public.team_log; delete from public.messages;");
  });

  const post = (channel: "app" | "email" | "both", updates = UPDATES) =>
    sendAnnouncement("live", { channel, title: WHATS_NEW_TITLE, body: updatesText(updates), audience: "everyone", updates }, { config, fetcher: accept, resend, emailFetch: mail });

  it("puts a card with its updates in chat, emails them, and logs and lists it as a What's new", async () => {
    const result = await post("both");
    expect(result).toMatchObject({ ok: true, value: { people: 1, phones: 1, delivered: 1, emailed: 3 } });
    const [card] = await createSupabaseMessageLog({} as never).listRecent(AMA, 5);
    expect(card.teamAnnouncement).toEqual({ title: WHATS_NEW_TITLE, updates: UPDATES });
    expect(card.body).toBe("Automated logging: Payment texts log themselves on iPhone.\nBudget alerts: A nudge at 80% and when you go over.\nFaster chat");
    const email = JSON.parse(String(mail.mock.calls[0][1]?.body))[0] as { html: string; text: string; subject: string };
    expect(email.subject).toBe(WHATS_NEW_TITLE);
    expect(email.html).toContain("<strong>Budget alerts</strong>");
    expect(email.html).toContain("A nudge at 80% and when you go over.");
    expect((await loadSent(settings))[0]).toMatchObject({ kind: "whats_new", title: WHATS_NEW_TITLE });
    const log = (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, 'Pyro' as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l")).rows.map(logEntry);
    expect(log.map((entry) => entry && sentence(entry))).toEqual(["sent What’s new “What’s new in Alfred” to everyone, in app and by email"]);
  });

  it("stays on the What's new page, newest first, and announcements don't", async () => {
    await post("email", [UPDATES[0]]);
    await sendAnnouncement("live", { channel: "email", title: "Back soon", body: "Hi.", audience: "everyone" }, { resend, emailFetch: mail });
    await post("email", [UPDATES[1]]);
    const posts = await loadWhatsNew(settings);
    expect(posts.map((item) => item.updates)).toEqual([[UPDATES[1]], [UPDATES[0]]]);
    expect((await loadSent(settings)).map((item) => item.kind)).toEqual(["whats_new", "announcement", "whats_new"]);
  });

  it("takes eight long updates, longer than an announcement's message may be", async () => {
    const long = Array.from({ length: 8 }, (_, index): Update => ({ icon: "sparkle", heading: `Update ${index + 1} `.padEnd(60, "x"), line: "y".repeat(280) }));
    expect(updatesText(long).length).toBeGreaterThan(2000);
    expect(await post("email", long)).toMatchObject({ ok: true });
  });
});

describe("What's new, read and shown", () => {
  it("notifies with just the headings, cut short for the lock screen", () => {
    expect(updatesHeadline(UPDATES)).toBe("Automated logging · Budget alerts · Faster chat");
    const many = Array.from({ length: 8 }, (_, index): Update => ({ icon: "sparkle", heading: `A long heading number ${index + 1} about something`, line: "" }));
    expect(updatesHeadline(many).length).toBeLessThanOrEqual(180);
    expect(updatesHeadline(many).endsWith("…")).toBe(true);
  });

  it("reads only well-formed updates back", () => {
    expect(readUpdates([UPDATES[0], { icon: "rocket", heading: "x", line: "" }, { icon: "chat", heading: "", line: "x" }, "nope", null])).toEqual([UPDATES[0]]);
    expect(readUpdates("nope")).toEqual([]);
  });

  it("carries its updates on the chat card, and an announcement carries none", () => {
    expect(teamAnnouncementNote({ title: "T", updates: UPDATES, gotIt: true })).toEqual({ title: "T", gotIt: true, updates: UPDATES });
    expect(teamAnnouncementNote({ title: "T" })).toEqual({ title: "T" });
    expect(teamAnnouncementNote(undefined)).toBeUndefined();
  });

  it("shows each update's icon, heading and line on the card, with one Got it", () => {
    const html = renderToStaticMarkup(createElement(TeamAnnouncementCard, { id: "m1", title: WHATS_NEW_TITLE, text: updatesText(UPDATES), updates: UPDATES, onGotIt: () => {} }));
    expect(html).toContain("<h2>What’s new in Alfred</h2>");
    expect(html).toContain("<p>3 updates</p>");
    expect(html).toContain("<strong>Automated logging</strong><span>Payment texts log themselves on iPhone.</span>");
    expect(html).toContain("<strong>Faster chat</strong></span>");
    expect(html.match(/<li>/g)).toHaveLength(3);
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it("reads to Alfred as news from the team, update by update", () => {
    expect(historyBody({ body: updatesText(UPDATES.slice(0, 1)), teamAnnouncement: { title: WHATS_NEW_TITLE, updates: UPDATES.slice(0, 1) } }))
      .toBe("News from the Alfred team, “What’s new in Alfred”: Automated logging: Payment texts log themselves on iPhone.");
  });

  it("groups the page into this week, then months, and marks only the newest update New", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    const groups = whatsNewGroups([
      { id: "a", updates: UPDATES.slice(0, 2), postedAt: "2026-12-04T09:00:00Z" },
      { id: "b", updates: [UPDATES[2]], postedAt: "2026-11-24T09:00:00Z" },
      { id: "c", updates: [UPDATES[0]], postedAt: "2026-11-12T09:00:00Z" },
      { id: "d", updates: [UPDATES[1]], postedAt: "2025-10-02T09:00:00Z" },
    ], now);
    expect(groups.map((group) => [group.label, group.items.map((item) => `${item.heading} · ${item.date}${item.isNew ? " · New" : ""}`)])).toEqual([
      ["This week", ["Automated logging · 4 Dec · New", "Budget alerts · 4 Dec"]],
      ["November", ["Faster chat · 24 Nov", "Automated logging · 12 Nov"]],
      ["October 2025", ["Budget alerts · 2 Oct"]],
    ]);
    expect(whatsNewGroups([{ id: "a", updates: UPDATES.slice(0, 1), postedAt: "2026-11-01T09:00:00Z" }], now)[0].items[0].isNew).toBe(false);
  });

  it("says it reaches everyone, and how many devices and emails", () => {
    const reach = { devices: { everyone: 37, iphone: 0, android: 37 }, emails: { everyone: 40, iphone: 0, android: 37 } };
    expect(whatsNewReach("both", reach)).toBe("Reaches everyone · 37 devices · 40 emails");
    expect(whatsNewReach("email", reach)).toBe("Reaches everyone · 40 emails");
  });
});
