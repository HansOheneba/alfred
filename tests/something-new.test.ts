import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ query: vi.fn(), requireOwner: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: hooks.query }));
vi.mock("@/lib/web/api", async (load) => ({ ...await load<typeof import("@/lib/web/api")>(), requireOwner: hooks.requireOwner }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

import { POST as answerRoute } from "@/app/api/announcements/answer/route";
import { POST as homeRoute } from "@/app/api/announcements/route";
import { SomethingNewInChat, SomethingNewSheet, sendAnnouncementAnswer } from "@/app/components/something-new";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ANNOUNCEMENTS, type Audience } from "@/lib/announcements/catalog";
import { announceOnHome, answerAnnouncement, answerNotNow, coveredByOnboarding, openAnnouncements } from "@/lib/announcements/store";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
// Synthetic people; nothing here reaches a real account.
const AMA = "00000000-0000-4000-8000-0000000000a1";
const KOFI = "00000000-0000-4000-8000-0000000000a2";
const ESI = "00000000-0000-4000-8000-0000000000a3";
const settings = {} as never;
const now = new Date("2026-12-04T09:00:00.000Z");
const onIphone = { userAgent: IPHONE, bankTextsOn: true, onboarded: true };

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create table public.profiles (id uuid primary key, onboarded_at timestamptz);
    create table public.ingest_tokens (owner_id uuid primary key, token_hash text not null, created_at timestamptz not null default now(), last_used_at timestamptz);
    create table public.bank_messages (id uuid primary key default gen_random_uuid(), owner_id uuid not null);
    create table public.conversations (id uuid primary key default gen_random_uuid(), owner_id uuid not null unique);
    create table public.messages (id uuid primary key default gen_random_uuid(), conversation_id uuid not null, owner_id uuid not null, channel text not null, role text not null,
      body text not null, client_id text, intent text, meta jsonb, created_at timestamptz not null default now());
    create unique index on public.messages (owner_id, client_id, role) where client_id is not null;
  `);
  const migration = readFileSync("supabase/migrations/20261204120000_announcements.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration); // Safe to run twice.
  hooks.query.mockImplementation(async (_settings: unknown, sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows);
}, 30_000);
afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec("delete from public.announcements; delete from public.ingest_tokens; delete from public.bank_messages; delete from public.messages; delete from public.conversations; delete from public.profiles;");
  await db.query("insert into public.profiles (id, onboarded_at) values ($1, now()), ($2, now()), ($3, now())", [AMA, KOFI, ESI]);
  await db.query("insert into public.conversations (owner_id) values ($1), ($2), ($3)", [AMA, KOFI, ESI]);
});

const TEXT = "Something new: I can log your balance texts for you. Set it up once on your iPhone, and each payment text shows up here for you to confirm.";

describe("who hears about balance texts", () => {
  const shows = (audience: Partial<Audience>) => ANNOUNCEMENTS["balance-texts"].shows({ ...onIphone, textsConnected: false, ...audience });

  it("someone who finished onboarding, on an iPhone, while bank texts are on", () => {
    expect(shows({})).toBe(true);
  });

  it("nobody else: other phones, bank texts off, onboarding not finished, or texts already connected", () => {
    expect(shows({ userAgent: ANDROID })).toBe(false);
    expect(shows({ userAgent: null })).toBe(false);
    expect(shows({ bankTextsOn: false })).toBe(false);
    expect(shows({ onboarded: false })).toBe(false);
    expect(shows({ textsConnected: true })).toBe(false);
  });

  it("nobody whose key has already carried a text, or who has a payment text filed", async () => {
    await db.query("insert into public.ingest_tokens (owner_id, token_hash, last_used_at) values ($1, 'h1', now())", [AMA]);
    await db.query("insert into public.bank_messages (owner_id) values ($1)", [KOFI]);
    // A key made but never used isn't connected yet.
    await db.query("insert into public.ingest_tokens (owner_id, token_hash) values ($1, 'h3')", [ESI]);
    const log = new MemoryMessageLog();
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now })).toBeNull();
    expect(await announceOnHome({ settings, log, ownerId: KOFI, audience: onIphone, now })).toBeNull();
    expect(await announceOnHome({ settings, log, ownerId: ESI, audience: onIphone, now })).toBe("balance-texts");
  });

  it("nobody whose onboarding already showed it on this iPhone; onboarding on another device doesn't count", async () => {
    await coveredByOnboarding(settings, AMA, { userAgent: IPHONE, bankTextsOn: true }, now);
    await coveredByOnboarding(settings, KOFI, { userAgent: ANDROID, bankTextsOn: true }, now);
    const log = new MemoryMessageLog();
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now })).toBeNull();
    expect(await announceOnHome({ settings, log, ownerId: KOFI, audience: onIphone, now })).toBe("balance-texts");
  });
});

describe("showing it once", () => {
  it("the first Home opens the pop-up and puts Alfred's message in Chat; every later Home shows nothing", async () => {
    const log = new MemoryMessageLog();
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now })).toBe("balance-texts");
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now })).toBeNull();
    const thread = await log.listRecent(AMA, 10);
    expect(thread).toHaveLength(1);
    expect(thread[0]).toMatchObject({ role: "assistant", body: ANNOUNCEMENTS["balance-texts"].chat, announcement: "balance-texts", intent: "announcement:balance-texts" });
    // Seen but not answered: Chat keeps its answer chips.
    expect(await openAnnouncements(settings, AMA)).toEqual(new Set(["balance-texts"]));
  });

  it("is per person, so another device of the same person shows nothing either", async () => {
    const log = new MemoryMessageLog();
    await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now });
    expect(await announceOnHome({ settings, log, ownerId: KOFI, audience: onIphone, now })).toBe("balance-texts");
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: { ...onIphone, userAgent: IPHONE.replace("18_2", "18_3") }, now })).toBeNull();
  });

  it("stays unseen when Alfred's message can't be saved, so the next Home tries again", async () => {
    const failing = { listRecent: vi.fn(), listByClientId: vi.fn(), append: vi.fn().mockRejectedValue(new Error("down")) };
    await expect(announceOnHome({ settings, log: failing, ownerId: AMA, audience: onIphone, now })).rejects.toThrow("down");
    const log = new MemoryMessageLog();
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now })).toBe("balance-texts");
  });

  it("reaches Home through its route, with the device the request came from", async () => {
    hooks.requireOwner.mockResolvedValue({ profile: { profileId: AMA, setup: { onboarded: true } }, settings: { supabase: settings } });
    const fromHome = (userAgent: string) => new Request("https://alfred.example/api/announcements", { method: "POST", headers: { origin: "https://alfred.example", "user-agent": userAgent }, body: "{}" });
    expect(await (await homeRoute(fromHome(ANDROID))).json()).toEqual({ ok: true, show: null });
    expect(await (await homeRoute(fromHome(IPHONE))).json()).toEqual({ ok: true, show: "balance-texts" });
    expect(await (await homeRoute(fromHome(IPHONE))).json()).toEqual({ ok: true, show: null });
    // Alfred's message is saved once, as a normal assistant message that remembers what it announced.
    const { rows } = await db.query<{ role: string; body: string; meta: unknown }>("select role, body, meta from public.messages where owner_id = $1", [AMA]);
    expect(rows).toEqual([{ role: "assistant", body: ANNOUNCEMENTS["balance-texts"].chat, meta: { announcement: "balance-texts" } }]);
  });
});

describe("an answer in one place closes both", () => {
  it("Not now on Home closes Chat's chips, and the pop-up never comes back", async () => {
    const log = new MemoryMessageLog();
    await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now });
    await answerAnnouncement(settings, AMA, "balance-texts", "not_now", now);
    expect(await openAnnouncements(settings, AMA)).toEqual(new Set());
    expect(await announceOnHome({ settings, log, ownerId: AMA, audience: onIphone, now })).toBeNull();
  });

  it("the first answer stands: a later tap elsewhere changes nothing", async () => {
    await announceOnHome({ settings, log: new MemoryMessageLog(), ownerId: AMA, audience: onIphone, now });
    await answerAnnouncement(settings, AMA, "balance-texts", "set_up", now);
    await answerAnnouncement(settings, AMA, "balance-texts", "not_now", new Date("2026-12-05T09:00:00.000Z"));
    const { rows } = await db.query<{ answer: string; answered_at: Date }>("select answer, answered_at from public.announcements where owner_id = $1", [AMA]);
    expect(rows).toEqual([{ answer: "set_up", answered_at: now }]);
  });

  it("Chat shows the chips only while it's open, and the picture never has Cancel or Confirm", () => {
    const open = renderToStaticMarkup(createElement(SomethingNewInChat, { id: "balance-texts", text: TEXT, open: true }));
    expect(open).toContain(">Set it up for me</button>");
    expect(open).toContain(">Set it up in Settings</button>");
    expect(open).toContain(">Not now</button>");
    expect(open).toContain("Kofi Chop Bar");
    expect(open).not.toContain("Cancel");
    expect(open).not.toContain(">Confirm<");
    const answered = renderToStaticMarkup(createElement(SomethingNewInChat, { id: "balance-texts", text: TEXT, open: false }));
    expect(answered).toContain("Kofi Chop Bar");
    expect(answered).not.toContain(">Set it up for me</button>");
    expect(answered).not.toContain(">Set it up in Settings</button>");
    expect(answered).not.toContain(">Not now</button>");
  });

  it("Chat shows one card: New, the title, Alfred's words without the lead-in, then the picture", () => {
    const card = renderToStaticMarkup(createElement(SomethingNewInChat, { id: "balance-texts", text: TEXT, open: true }));
    expect(card.match(/<section/g)).toHaveLength(1);
    expect(card).toContain(">New<");
    expect(card).toContain("Alfred can log your balance texts now");
    expect(card).toContain("I can log your balance texts for you.");
    expect(card).not.toContain("Something new:");
    expect(card.indexOf("I can log")).toBeLessThan(card.indexOf("Kofi Chop Bar"));
  });

  it("the pop-up has the design's pill, title and two answers, and its picture has no Cancel or Confirm", () => {
    const sheet = renderToStaticMarkup(createElement(SomethingNewSheet, { id: "balance-texts", onClose: () => undefined }));
    expect(sheet).toContain(">New<");
    expect(sheet).toContain("Alfred can log your balance texts now");
    expect(sheet.indexOf("Not now")).toBeLessThan(sheet.indexOf("Set it up"));
    expect(sheet).not.toContain("Cancel");
    expect(sheet).not.toContain("Confirm");
  });
});

describe("Not now asks Alfred nothing", () => {
  it("Chat's Not now goes to the announcement's own endpoint, never to the chat", async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    expect(await sendAnnouncementAnswer("balance-texts", "not_now", request)).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe("/api/announcements/answer");
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ id: "balance-texts", answer: "not_now" });
  });

  it("the endpoint only records the answer: no network call, so no model call", async () => {
    hooks.requireOwner.mockResolvedValue({ profile: { profileId: AMA, setup: { onboarded: true } }, settings: { supabase: settings } });
    await announceOnHome({ settings, log: new MemoryMessageLog(), ownerId: AMA, audience: onIphone, now });
    const network = vi.spyOn(globalThis, "fetch");
    const response = await answerRoute(new Request("https://alfred.example/api/announcements/answer", {
      method: "POST", headers: { origin: "https://alfred.example", "content-type": "application/json" }, body: JSON.stringify({ id: "balance-texts", answer: "not_now" }),
    }));
    expect(response.status).toBe(200);
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
    expect(await openAnnouncements(settings, AMA)).toEqual(new Set());
  });

  it("Not now puts their answer and Alfred's pointer to Settings in Chat, once", async () => {
    hooks.requireOwner.mockResolvedValue({ profile: { profileId: AMA, setup: { onboarded: true } }, settings: { supabase: settings } });
    await announceOnHome({ settings, log: new MemoryMessageLog(), ownerId: AMA, audience: onIphone, now });
    const post = () => answerRoute(new Request("https://alfred.example/api/announcements/answer", {
      method: "POST", headers: { origin: "https://alfred.example", "content-type": "application/json" }, body: JSON.stringify({ id: "balance-texts", answer: "not_now" }),
    }));
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200); // Tapped again, or from the pop-up after Chat: no second reply.
    const { rows } = await db.query<{ role: string; body: string }>("select role, body from public.messages where owner_id = $1 and meta is null order by created_at, role desc", [AMA]);
    expect(rows).toEqual([
      { role: "user", body: "Not now" },
      { role: "assistant", body: "No problem. You can set it up any time in Settings, under Automated logging." },
    ]);
  });

  it("Set it up first means no Not now reply later", async () => {
    const log = new MemoryMessageLog();
    await answerAnnouncement(settings, AMA, "balance-texts", "set_up", now);
    await answerNotNow({ settings, log, ownerId: AMA, id: "balance-texts", now });
    expect(await log.listRecent(AMA, 10)).toEqual([]);
  });

  it("refuses other sites and unknown announcements or answers", async () => {
    hooks.requireOwner.mockResolvedValue({ profile: { profileId: AMA, setup: { onboarded: true } }, settings: { supabase: settings } });
    const post = (body: unknown, origin = "https://alfred.example") => answerRoute(new Request("https://alfred.example/api/announcements/answer", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect((await post({ id: "balance-texts", answer: "not_now" }, "https://elsewhere.example")).status).toBe(403);
    expect((await post({ id: "something-else", answer: "not_now" })).status).toBe(400);
    expect((await post({ id: "balance-texts", answer: "maybe" })).status).toBe(400);
  });
});
