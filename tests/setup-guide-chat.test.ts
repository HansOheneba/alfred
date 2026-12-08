import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ query: vi.fn(), requireOwner: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: hooks.query }));
vi.mock("@/lib/web/api", async (load) => ({ ...await load<typeof import("@/lib/web/api")>(), requireOwner: hooks.requireOwner }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

import { POST as stepRoute } from "@/app/api/onboarding/texts/chat-step/route";
import { SetupGuideCard, sendSetupStep } from "@/app/chat/setup-guide-card";
import { AutomationGuide } from "@/app/onboarding/balance-texts";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { buildSystemPromptParts } from "@/lib/ai/prompts";
import { converse, type TurnDeps } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { parseModelOutput, type InterpretedAction } from "@/lib/finance/schemas";
import { MemoryLearningLog } from "@/lib/learning/log";
import { SETUP_NEEDS_NEWER_IOS, SETUP_OFFER, SETUP_ON_IPHONE_ONLY, SETUP_QUIET, SETUP_SWITCHED_OFF, SETUP_WORKING, confirmSetupWorking, nudgeSetupIfQuiet, type SetupStep } from "@/lib/onboarding/chat-setup";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
// Synthetic people; nothing here reaches a real account.
const AMA = "00000000-0000-4000-8000-0000000000b1";
const settings = {} as never;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table public.conversations (id uuid primary key default gen_random_uuid(), owner_id uuid not null unique);
    -- PGlite's clock can give two quick inserts the same time; a second apart keeps the conversation in order.
    create sequence message_order;
    create table public.messages (id uuid primary key default gen_random_uuid(), conversation_id uuid not null, owner_id uuid not null, channel text not null, role text not null,
      body text not null, client_id text, intent text, meta jsonb,
      created_at timestamptz not null default timestamptz '2026-12-05 09:00:00+00' + nextval('message_order') * interval '1 second');
    create unique index on public.messages (owner_id, client_id, role) where client_id is not null;
  `);
  hooks.query.mockImplementation(async (_settings: unknown, sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows);
}, 30_000);
afterAll(async () => { await db?.close(); });

const bankTexts = process.env.ALFRED_BANK_TEXTS;
beforeEach(async () => {
  process.env.ALFRED_BANK_TEXTS = "on";
  await db.exec("delete from public.messages; delete from public.conversations;");
  await db.query("insert into public.conversations (owner_id) values ($1)", [AMA]);
  hooks.requireOwner.mockResolvedValue({ profile: { profileId: AMA }, settings: { supabase: settings } });
});
afterEach(() => {
  if (bankTexts === undefined) delete process.env.ALFRED_BANK_TEXTS;
  else process.env.ALFRED_BANK_TEXTS = bankTexts;
});

const tap = (step: unknown, origin = "https://alfred.example") => stepRoute(new Request("https://alfred.example/api/onboarding/texts/chat-step", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ step }),
}));

/** The conversation as Chat reads it back: who said what, and which card each Alfred message is. */
async function thread() {
  const { rows } = await db.query<{ role: string; body: string; meta: { setupGuide?: { step: SetupStep } } | null }>(
    "select role, body, meta from public.messages where owner_id = $1 order by created_at, id", [AMA]);
  return rows.map((row) => [row.role, row.body, row.meta?.setupGuide?.step ?? null]);
}

async function offerInChat() {
  await db.query(`insert into public.messages (conversation_id, owner_id, channel, role, body, intent, meta)
    select id, owner_id, 'web', 'assistant', $2, 'set_up_texts', '{"setupGuide":{"step":"offer"}}'::jsonb from public.conversations where owner_id = $1`, [AMA, SETUP_OFFER]);
}

describe("after Done, waiting to hear from the automation", () => {
  const log = createSupabaseMessageLog(settings);
  const DONE = ["assistant", "Almost there. I’ll know it’s on when your next payment text comes through.", "done"];
  // Done was tapped on 5 Dec just after 09:00.
  const DAY_LATER = new Date("2026-12-06T09:01:00Z");
  const HOURS_LATER = new Date("2026-12-05T20:00:00Z");
  async function atDone() {
    await offerInChat();
    for (const step of ["copy", "add", "link", "automation", "done"]) await tap(step);
  }
  const loadChat = async (now: Date) => nudgeSetupIfQuiet(log, AMA, await log.listRecent(AMA, 80), now);

  it("says You're all set when the automation's first text arrives, once", async () => {
    await atDone();
    await confirmSetupWorking(log, AMA);
    await confirmSetupWorking(log, AMA);
    expect((await thread()).slice(-2)).toEqual([DONE, ["assistant", SETUP_WORKING, null]]);
    // Heard from it, so a day later there's nothing to nudge about.
    expect(await loadChat(DAY_LATER)).toBe(false);
    expect((await thread()).at(-1)).toEqual(["assistant", SETUP_WORKING, null]);
  });

  it("says nothing before Done, so a text mid-walkthrough doesn't claim it's on", async () => {
    await offerInChat();
    await tap("copy");
    const before = await thread();
    await confirmSetupWorking(log, AMA);
    expect(await thread()).toEqual(before);
  });

  it("waits a day, then says it may not be on and puts the last step back, once", async () => {
    await atDone();
    expect(await loadChat(HOURS_LATER)).toBe(false);
    expect((await thread()).at(-1)).toEqual(DONE);
    const network = vi.spyOn(globalThis, "fetch");
    expect(await loadChat(DAY_LATER)).toBe(true);
    expect(await loadChat(DAY_LATER)).toBe(false);
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
    expect((await thread()).slice(-3)).toEqual([
      DONE,
      ["assistant", SETUP_QUIET, null],
      ["assistant", "Last step: turn on the automation", "automation"],
    ]);
    // A text that arrives now is for the card they're back on, not the old Done.
    await confirmSetupWorking(log, AMA);
    expect((await thread()).at(-1)).toEqual(["assistant", "Last step: turn on the automation", "automation"]);
  });

  it("lets them tap Done again on the card it put back, and waits again from there", async () => {
    await atDone();
    await loadChat(DAY_LATER);
    expect((await tap("done")).status).toBe(200);
    expect((await thread()).slice(-2)).toEqual([["user", "Done", null], DONE]);
    await confirmSetupWorking(log, AMA);
    expect((await thread()).at(-1)).toEqual(["assistant", SETUP_WORKING, null]);
  });
});

describe("moving through the walkthrough in Chat", () => {
  it("goes from the offer to Almost there with the person's taps and Alfred's cards, asking no model", async () => {
    await offerInChat();
    const network = vi.spyOn(globalThis, "fetch");
    expect((await tap("copy")).status).toBe(200);
    expect((await tap("add")).status).toBe(200);
    expect((await tap("link")).status).toBe(200);
    expect((await tap("automation")).status).toBe(200);
    expect((await tap("done")).status).toBe(200);
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
    expect(await thread()).toEqual([
      ["assistant", SETUP_OFFER, "offer"],
      ["user", "Set it up for me", null],
      ["assistant", "Step 1 of 4: Copy your key", "copy"],
      ["user", "Copy my key", null],
      ["assistant", "Step 2 of 4: Add the shortcut", "add"],
      ["user", "I’ve added it", null],
      ["assistant", "Step 3 of 4: Link to your account", "link"],
      // Linking moves on by itself: Alfred says so, with no tap from them.
      ["assistant", "You’re linked.", null],
      ["assistant", "Last step: turn on the automation", "automation"],
      ["user", "Done", null],
      // Done is only their word for it: Alfred waits to hear from the automation.
      ["assistant", "Almost there. I’ll know it’s on when your next payment text comes through.", "done"],
    ]);
  });

  it("starts from the announcement with no card yet", async () => {
    expect((await tap("copy")).status).toBe(200);
    expect(await thread()).toEqual([["user", "Set it up for me", null], ["assistant", "Step 1 of 4: Copy your key", "copy"]]);
  });

  it("is safe to tap twice, one after the other or both at once", async () => {
    await offerInChat();
    await Promise.all([tap("copy"), tap("copy")]);
    expect((await tap("copy")).status).toBe(200);
    expect(await thread()).toHaveLength(3);
    await Promise.all([tap("add"), tap("add")]);
    expect(await thread()).toHaveLength(5);
  });

  it("ignores a tap on a card that has moved on, and can start over once done", async () => {
    await offerInChat();
    expect((await tap("link")).status).toBe(409);
    expect((await tap("done")).status).toBe(409);
    expect(await thread()).toHaveLength(1);
    expect((await tap("add")).status).toBe(409);
    for (const step of ["copy", "add", "link", "automation", "done", "copy"]) await tap(step);
    expect((await thread()).at(-1)).toEqual(["assistant", "Step 1 of 4: Copy your key", "copy"]);
  });

  it("goes back to copying a new key on Add it again, saying Add it again", async () => {
    await offerInChat();
    for (const step of ["copy", "add", "link"]) await tap(step);
    expect((await tap("copy")).status).toBe(200);
    expect((await thread()).slice(-2)).toEqual([["user", "Add it again", null], ["assistant", "Step 1 of 4: Copy your key", "copy"]]);
  });

  it("while waiting at Link, has the setup screen the shortcut opens send them back to Chat, until linked", async () => {
    await tap("copy");
    await tap("add");
    expect((await tap("link")).headers.get("set-cookie")).toMatch(/^alfred-texts-setup=chat; Path=\/; Max-Age=1800; HttpOnly; SameSite=Lax; Secure$/);
    expect((await tap("automation")).headers.get("set-cookie")).toMatch(/^alfred-texts-setup=; Path=\/; Max-Age=0;/);
  });

  it("refuses other sites, unknown steps, the offer (only Alfred's answer makes one), and runs only while bank texts are on", async () => {
    expect((await tap("add", "https://elsewhere.example")).status).toBe(403);
    expect((await tap("offer")).status).toBe(400);
    expect((await tap("finish")).status).toBe(400);
    process.env.ALFRED_BANK_TEXTS = "off";
    expect((await tap("add")).status).toBe(410);
    expect(await thread()).toEqual([]);
  });

  it("is what the cards send", async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    expect(await sendSetupStep("link", request)).toBe(true);
    expect(request.mock.calls[0][0]).toBe("/api/onboarding/texts/chat-step");
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ step: "link" });
    // A card that has moved on still counts, so Chat refreshes to the newest one; a failure doesn't.
    expect(await sendSetupStep("link", vi.fn().mockResolvedValue(new Response("{}", { status: 409 })))).toBe(true);
    expect(await sendSetupStep("link", vi.fn().mockResolvedValue(new Response("{}", { status: 500 })))).toBe(false);
  });

  it("keeps each card on its message when read back from a log with no database", async () => {
    const log = new MemoryMessageLog();
    await log.append({ ownerId: AMA, role: "assistant", channel: "web", body: SETUP_OFFER, setupGuide: { step: "offer" } });
    expect((await log.listRecent(AMA, 5))[0].setupGuide).toEqual({ step: "offer" });
  });
});

const card = (step: SetupStep, live = true, text = "") => renderToStaticMarkup(createElement(SetupGuideCard, { step, text, live }));

describe("each step's card", () => {
  it("offer: Alfred's answer, the balance-text picture, Set it up for me and Set it up in Settings", () => {
    const html = card("offer", true, SETUP_OFFER);
    expect(html).toContain(SETUP_OFFER);
    expect(html).toContain("Chop Bar");
    expect(html).not.toContain(">Confirm<");
    expect(html).toContain(">Set it up for me</button>");
    expect(html).toMatch(/<a[^>]*href="\/onboarding\/texts"[^>]*>Set it up in Settings<\/a>/);
  });

  it("offer: a fix for where they got stuck comes first, as its own paragraph", () => {
    const html = card("offer", true, `Tap Add Shortcut in the Shortcuts app, then come back here.\n\n${SETUP_OFFER}`);
    expect(html).toContain("<p>Tap Add Shortcut in the Shortcuts app, then come back here.</p><p>I can set it up");
  });

  it("step 1: the count, the title, the shortcut's tile, and only Copy my key", () => {
    const html = card("copy");
    expect(html).toContain(">Step 1 of 4<");
    expect(html).toContain("<h2>Copy your key</h2>");
    expect(html).toContain("<b>Send to Alfred</b>");
    expect(html).toContain(">Copy my key</button>");
    expect(html).not.toContain(">Add the shortcut</button>");
  });

  it("step 2: the count, the title, the shortcut's tile, and Add the shortcut; I've added it comes after tapping it", () => {
    const html = card("add");
    expect(html).toContain(">Step 2 of 4<");
    expect(html).toContain("<h2>Add the shortcut</h2>");
    expect(html).toContain("<b>Send to Alfred</b>");
    expect(html).toContain(">Add the shortcut</button>");
    expect(html).not.toContain("I’ve added it");
  });

  it("step 3: Link to my account and Add it again", () => {
    const html = card("link");
    expect(html).toContain(">Step 3 of 4<");
    expect(html).toContain("<h2>Link to your account</h2>");
    expect(html).toContain("<b>Send to Alfred</b>");
    expect(html).toContain(">Link to my account</button>");
    expect(html).toContain(">Add it again</button>");
  });

  it("step 4: asks which iOS until the phone says, then Done and Open Shortcuts", () => {
    const html = card("automation");
    expect(html).toContain(">Step 4 of 4<");
    expect(html).toContain("<h2>Last step: turn on the automation</h2>");
    // Rendered before the browser is known, so it asks; on the phone the browser's version decides when it can.
    expect(html).toContain("Which iOS is your iPhone on?");
    expect(html).toContain(">Done</button>");
    expect(html).toMatch(/<a[^>]*href="shortcuts:\/\/open-shortcut\?name=Send%20to%20Alfred"[^>]*>Open Shortcuts<\/a>/);
  });

  it("step 3 on a known iOS 27: the guide video in both themes, muted and inline with its still", () => {
    const html = renderToStaticMarkup(createElement(AutomationGuide, { fit: "ios27", shown: true }));
    for (const theme of ["light", "dark"]) {
      expect(html).toContain(`data-file="/guides/automated-logging/ios27/turn-on-the-automation-${theme}.mp4"`);
      expect(html).toContain(`<img class="bt-${theme}" src="/guides/automated-logging/ios27/turn-on-the-automation-${theme}.jpg"`);
    }
    expect(html).toMatch(/<video[^>]*playsInline=""/);
    // Opening Chat downloads no video; the first Play does.
    expect(html).toMatch(/<video[^>]*preload="none"/);
    expect(html).not.toMatch(/<video[^>]*autoPlay/);
    expect(html).toMatch(/<video[^>]*muted=""/);
  });

  it("done: Almost there and what happens next, with nothing to tap", () => {
    const html = card("done");
    expect(html).toContain("<h2>Almost there</h2>");
    expect(html).toContain("I’ll know it’s on when your next payment text comes through.");
    expect(html).not.toContain("<button");
  });

  it.each(["offer", "copy", "add", "link", "automation"] as const)("an earlier %s card keeps its picture but loses its buttons", (step) => {
    const html = card(step, false, SETUP_OFFER);
    expect(html).not.toContain("alfred-something-new-chips");
    expect(html).not.toMatch(/<button[^>]*alfred-chat-answer-chip/);
    expect(html).not.toContain("Set it up in Settings");
    expect(html).not.toContain("Open Shortcuts");
  });
});

const IPHONE_BANK = { type: "set_up_texts" } as InterpretedAction;

function turn(reply: () => InterpretedAction, userAgent: string | null) {
  const store = new MemoryFinanceStore();
  const interpret = vi.fn(async () => reply());
  const voice = vi.fn(async (request: { draft: string }) => request.draft);
  const deps: TurnDeps = { store, interpret, voice, messages: new MemoryMessageLog(), createId: () => "7a1b2c3d-4444-4444-8444-000000000001" };
  const ctx: ActionContext = {
    profile: profile(42), store, now: new Date("2026-12-05T09:00:00.000Z"), updateId: 1, chatId: 100, confirmTransactions: "always",
    pendingTtlMs: 600_000, createId: deps.createId, createActionId: () => "setupaction01", userAgent,
  };
  return { said: (text: string) => converse(text, ctx, deps, { channel: "web" }), interpret, voice };
}

describe("asking Alfred how to set it up", () => {
  it("reads set_up_texts from the model", () => {
    expect(parseModelOutput('{"type":"set_up_texts"}')).toEqual({ success: true, data: { type: "set_up_texts" } });
  });

  it("answers on an iPhone with the walkthrough's first card, in fixed words the model didn't write", async () => {
    const { said, interpret, voice } = turn(() => IPHONE_BANK, IPHONE);
    const reply = await said("Oh really how do I do that?");
    expect(reply).toMatchObject({ kind: "text", text: SETUP_OFFER, setupGuide: { step: "offer" }, intent: "set_up_texts" });
    expect(interpret).toHaveBeenCalledTimes(1);
    expect(voice).not.toHaveBeenCalled();
  });

  it("says plainly it's iPhone only for now elsewhere, with no card", async () => {
    for (const userAgent of [ANDROID, null]) {
      const reply = await turn(() => IPHONE_BANK, userAgent).said("how do I set up automated logging?");
      expect(reply.text).toBe(SETUP_ON_IPHONE_ONLY);
      expect(reply.setupGuide).toBeUndefined();
    }
  });

  it("says an iPhone too old for the automation needs updating, with no card", async () => {
    const OLD_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
    const reply = await turn(() => IPHONE_BANK, OLD_IPHONE).said("how do I set up automated logging?");
    expect(reply.text).toBe(SETUP_NEEDS_NEWER_IOS);
    expect(reply.text).toContain("iOS 17 or later");
    expect(reply.setupGuide).toBeUndefined();
  });

  it("says it's switched off while bank texts are off", async () => {
    process.env.ALFRED_BANK_TEXTS = "off";
    const reply = await turn(() => IPHONE_BANK, IPHONE).said("how do I turn it on?");
    expect(reply).toMatchObject({ text: SETUP_SWITCHED_OFF });
    expect(reply.setupGuide).toBeUndefined();
  });

  it("keeps a calm fix for where they're stuck ahead of the offer, on the same card", async () => {
    const fix = "No worries. Tap Add the shortcut, then Add Shortcut in the Shortcuts app.";
    const reply = await turn(() => ({ type: "several", actions: [{ type: "chat", message: fix, topic: "other" }, { type: "set_up_texts" }] }) as InterpretedAction, IPHONE).said("I'm stuck, I don't see it");
    expect(reply.text).toBe(`${fix}\n\n${SETUP_OFFER}`);
    expect(reply.setupGuide).toEqual({ step: "offer" });
  });

  it("keeps a Confirm card asked for in the same message, with the offer as words beside it", async () => {
    const lunch = { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "45.00", currency: "GHS", category: "Food", description: "Lunch", date: null }] };
    const reply = await turn(() => ({ type: "several", actions: [lunch, { type: "set_up_texts" }] }) as InterpretedAction, IPHONE).said("spent 45 on lunch, and how do I set up automated logging?");
    expect(reply.kind).toBe("confirm");
    expect(reply.text).toContain(SETUP_OFFER);
    expect(reply.setupGuide).toBeUndefined();
  });

  it("saves the card on Alfred's message, from the device the message came from", async () => {
    const messages = new MemoryMessageLog();
    const owner = profile(42);
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto", userAgent: IPHONE },
      store: new MemoryFinanceStore(), messages, learning: new MemoryLearningLog(), interpret: vi.fn(async () => IPHONE_BANK), now: () => new Date("2026-12-05T09:00:00.000Z"),
      createId: () => "7a1b2c3d-9999-4999-8999-000000000078", createActionId: () => "setup-action",
    };
    const result = await handleProfileTurn(owner, { text: "Oh really how do I do that?", clientId: "6f0a3c2e-7777-4777-8777-000000000002" }, deps);
    expect(result.messages?.map((message) => [message.role, message.body, message.setupGuide ?? null])).toEqual([
      ["user", "Oh really how do I do that?", null],
      ["assistant", SETUP_OFFER, { step: "offer" }],
    ]);
  });
});

describe("what Alfred knows about automated logging", () => {
  const [cached, perMessage] = buildSystemPromptParts({
    today: "2026-12-05", timezone: "Africa/Accra", currency: "GHS", recent: [], context: null, preferredName: "Ama", channel: "web",
  } as unknown as Parameters<typeof buildSystemPromptParts>[0]);

  it("is in the cached part, never the per-message part", () => {
    expect(cached).toMatch(/Automated logging: on iPhone, Alfred logs payment texts by itself/);
    expect(cached).toMatch(/Send to Alfred/);
    expect(cached).toMatch(/the word \\?"GHS\\?"/);
    expect(cached).toMatch(/Money in, Money out or Between your accounts/);
    expect(cached).toMatch(/iPhone only for now/);
    expect(perMessage).not.toMatch(/Automated logging|Send to Alfred/);
    // Its field shape sits with every other action's, after the notebook, as before.
    expect(perMessage).toContain('{"type":"set_up_texts"}');
  });

  it("says when to walk them through it, and never to refuse or blame", () => {
    expect(cached).toMatch(/how do I do that\?/);
    expect(cached).toMatch(/didn't log or it's not logging/);
    expect(cached).toMatch(/Never say you can't help with the setup/);
    expect(cached).toMatch(/I'm stuck.*never blame them/);
  });

  it("keeps the balance rule about answering balance questions, so it doesn't forbid the setup", () => {
    expect(cached).toMatch(/Never tell them to send or forward bank texts to answer it\./);
  });
});
