import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), gate: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ projectRef: "jcenaxceqynywmottkxu", host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { addFeedbackNote, letInByEmail, NO_STAGING, NOT_FOR_YOU, sendAgain, setFeedbackStatus, setMonthlyLimit, takeBack } from "@/lib/backoffice/team-action";
import { logEntry, sentence, type TeamLogRow } from "@/lib/backoffice/team-log";
import { WAITLIST_ROWS, waitlistEntry, type WaitlistRow } from "@/lib/backoffice/waitlist";
import { MARK_ACCOUNT_CREATED } from "@/lib/waitlist/invite";
import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_PROJECT_REF } from "@/lib/config";
import { availableSources, pageSource, SOURCES, STAGING_APP_URL } from "@/lib/backoffice/sources";
import { INSERT_TEAM_LOG } from "@/lib/backoffice/team-action";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

const PYRO = "00000000-0000-4000-8000-0000000000b1";
const HANS = "00000000-0000-4000-8000-0000000000b2";
const AMA = "00000000-0000-4000-8000-0000000000b3";
const FEEDBACK = "00000000-0000-4000-8000-0000000000c1";

describe("a waitlist row's state", () => {
  const at = (iso: string) => new Date(iso);
  it("is waiting, invited or joined, from the row alone", () => {
    const row: WaitlistRow = { email: "ama@example.com", created_at: at("2026-12-01T08:00:00Z"), invited_at: null, account_created_at: null, unsent: false };
    expect(waitlistEntry(row)).toEqual({ state: "waiting", email: "ama@example.com", joinedListAt: "2026-12-01T08:00:00.000Z" });
    expect(waitlistEntry({ ...row, invited_at: at("2026-12-02T08:00:00Z") })).toEqual({ state: "invited", email: "ama@example.com", invitedAt: "2026-12-02T08:00:00.000Z", unsent: false });
    expect(waitlistEntry({ ...row, invited_at: at("2026-12-02T08:00:00Z"), account_created_at: at("2026-12-02T09:00:00Z") }))
      .toEqual({ state: "joined", email: "ama@example.com", invitedAt: "2026-12-02T08:00:00.000Z", accountCreatedAt: "2026-12-02T09:00:00.000Z" });
  });
});

describe("the live and staging databases", () => {
  const staging = { STAGING_SUPABASE_DB_PASSWORD: "pw", STAGING_SUPABASE_SERVICE_ROLE_KEY: "key" };
  it("offers staging only when both of its variables are set, and never stands live in for it", () => {
    expect(availableSources({})).toEqual(["live"]);
    expect(availableSources({ STAGING_SUPABASE_DB_PASSWORD: "pw" })).toEqual(["live"]);
    expect(availableSources(staging)).toEqual(["live", "staging"]);
    expect(SOURCES.staging({})).toBeNull();
    expect(pageSource("staging", {})).toBe("live");
    expect(pageSource("staging", staging)).toBe("staging");
    expect(pageSource("anything", staging)).toBe("live");
  });

  it("points staging at its own project and its own app", () => {
    const source = SOURCES.staging(staging)!;
    expect(source.settings).toMatchObject({ projectRef: ALFRED_STAGING_PROJECT_REF, user: `postgres.${ALFRED_STAGING_PROJECT_REF}`, password: "pw" });
    expect(source.appUrl).toBe(STAGING_APP_URL);
  });
});

describe.skipIf(!hasPglite)("team actions on an ephemeral PostgreSQL", () => {
  let db: Database;
  let stagingDb: Database;
  const log = async () => (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, p.preferred_name as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l join public.profiles p on p.id = l.actor_id order by l.created_at, l.id")).rows;
  const waitlist = async () => (await db.query<WaitlistRow>(WAITLIST_ROWS)).rows.map(waitlistEntry);

  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, PYRO, "pyro@example.com", "Pyro");
    await addPerson(db, HANS, "hans@example.com", "Hans");
    await db.query("insert into public.team_members (profile_id) values ($1), ($2)", [PYRO, HANS]);
    // Staging has its own people; the live team members have no rows there.
    stagingDb = await migratedDatabase();
  }, 120_000);
  afterAll(async () => { await db?.close(); await stagingDb?.close(); });
  const pick = (settings: { projectRef?: string }) => (settings.projectRef === ALFRED_STAGING_PROJECT_REF ? stagingDb : db);

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    mocks.query.mockImplementation(async (settings: { projectRef?: string }, sql: string, args: unknown[] = []) => (await pick(settings).query(sql, args)).rows);
    mocks.gate.mockResolvedValue({ kind: "member", memberId: PYRO });
    await db.exec("delete from public.team_log; delete from public.feedback_notes; delete from public.feedback; delete from public.waitlist; update public.team_settings set monthly_model_limit_usd = 20;");
    await db.exec("delete from public.profiles where id not in ('" + PYRO + "','" + HANS + "'); delete from auth.users where id not in ('" + PYRO + "','" + HANS + "');");
    await db.query("insert into public.waitlist (email, created_at) values ('kofi@example.com', '2026-12-02T08:00:00Z'), ('esi@example.com', '2026-12-01T08:00:00Z')");
    await stagingDb.exec("delete from public.feedback_notes; delete from public.feedback; delete from public.waitlist; delete from public.team_log;");
  });

  it("lets someone in on staging: staging's waitlist, staging's app in the email, the live log", async () => {
    vi.stubEnv("STAGING_SUPABASE_DB_PASSWORD", "staging-pw");
    vi.stubEnv("STAGING_SUPABASE_SERVICE_ROLE_KEY", "staging-key");
    await stagingDb.query("insert into public.waitlist (email) values ('tester@example.com')");
    expect(await letInByEmail("staging", "tester@example.com")).toEqual({ ok: true, value: { email: "tester@example.com", emailed: true } });

    // Every change went to staging; only the log line went to live.
    for (const [settings, sql] of mocks.query.mock.calls as [{ projectRef: string }, string][]) {
      expect(settings.projectRef).toBe(sql === INSERT_TEAM_LOG ? ALFRED_SUPABASE_PROJECT_REF : ALFRED_STAGING_PROJECT_REF);
    }
    expect((await stagingDb.query("select invited_at is not null as invited from public.waitlist")).rows).toEqual([{ invited: true }]);
    expect((await db.query("select email from public.waitlist where invited_at is not null")).rows).toEqual([]);
    expect((await stagingDb.query("select * from public.team_log")).rows).toEqual([]);
    const line = (await log())[0]!;
    expect(line).toMatchObject({ kind: "let_in", subject: "tester@example.com", detail: { source: "staging" } });
    expect(logEntry(line)).toMatchObject({ source: "staging", actorName: "Pyro" });

    const email = JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]!.body)) as { text: string; html: string };
    expect(email.text).toContain(`${STAGING_APP_URL}/signup`);
    expect(email.html).toContain(`${STAGING_APP_URL}/signup`);
    expect(email.text).not.toContain("https://app.alfred.designtechie.com");
  });

  it("adds a note to staging's feedback from a live team member", async () => {
    vi.stubEnv("STAGING_SUPABASE_DB_PASSWORD", "staging-pw");
    vi.stubEnv("STAGING_SUPABASE_SERVICE_ROLE_KEY", "staging-key");
    await addPerson(stagingDb, AMA, "ama@example.com", "Ama Mensah");
    await stagingDb.query("insert into public.feedback (id, owner_id, body) values ($1, $2, 'Staging feedback')", [FEEDBACK, AMA]);
    expect(await addFeedbackNote("staging", FEEDBACK, "Seen on staging.")).toEqual({ ok: true, value: null });
    expect(await setFeedbackStatus("staging", FEEDBACK, "done")).toEqual({ ok: true, value: null });
    expect((await stagingDb.query("select author_id::text, body from public.feedback_notes")).rows).toEqual([{ author_id: PYRO, body: "Seen on staging." }]);
    expect((await log()).map((row) => logEntry(row)!.source)).toEqual(["staging", "staging"]);
  });

  it("does nothing on staging when staging isn't set up, rather than touch live", async () => {
    vi.stubEnv("STAGING_SUPABASE_DB_PASSWORD", "");
    vi.stubEnv("STAGING_SUPABASE_SERVICE_ROLE_KEY", "");
    expect(await letInByEmail("staging", "kofi@example.com")).toEqual({ ok: false, reason: "failed", text: NO_STAGING });
    expect(mocks.query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("lets someone in once, emails them, and logs who did it", async () => {
    expect(await letInByEmail("live", "kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: true } });
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")?.state).toBe("invited");
    expect(await letInByEmail("live", "kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    const entries = (await log()).map(logEntry);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "let_in", actorName: "Pyro", email: "kofi@example.com", emailed: true });
    expect(sentence(entries[0]!)).toBe("let in kofi@example.com");
  });

  it("still lets them in when the email fails, and notes that it didn't send", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 500 }));
    expect(await letInByEmail("live", "kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: false } });
    expect((await log())[0]).toMatchObject({ kind: "let_in", detail: { emailed: false, source: "live" } });
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")).toMatchObject({ state: "invited", unsent: true });
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 200 }));
    await sendAgain("live", "kofi@example.com");
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")).toMatchObject({ state: "invited", unsent: false });
  });

  it("keeps the row once their account is made, and shows them as joined", async () => {
    await letInByEmail("live", "kofi@example.com");
    await db.query(MARK_ACCOUNT_CREATED, ["kofi@example.com"]);
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")).toMatchObject({ state: "joined", email: "kofi@example.com" });
  });

  it("takes back an invite with no account yet, but never from someone who joined", async () => {
    await letInByEmail("live", "kofi@example.com");
    await letInByEmail("live", "esi@example.com");
    await db.query(MARK_ACCOUNT_CREATED, ["esi@example.com"]);
    mocks.gate.mockResolvedValue({ kind: "member", memberId: HANS });
    expect(await takeBack("live", "esi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    expect(await takeBack("live", "kofi@example.com")).toEqual({ ok: true, value: null });
    const states = Object.fromEntries((await waitlist()).map((entry) => [entry.email, entry.state]));
    expect(states).toEqual({ "kofi@example.com": "waiting", "esi@example.com": "joined" });
    // Lines written in the same instant have no order between them, so find it by kind.
    const last = (await log()).map(logEntry).find((entry) => entry?.kind === "took_back")!;
    expect(last).toMatchObject({ kind: "took_back", actorName: "Hans" });
    expect(sentence(last)).toBe("took back the invite for kofi@example.com");
  });

  it("sends the invite again only to someone invited without an account", async () => {
    expect(await sendAgain("live", "kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    await letInByEmail("live", "kofi@example.com");
    expect(await sendAgain("live", "kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: true } });
    expect((await log()).map((row) => sentence(logEntry(row)!))).toContain("sent the invite again to kofi@example.com");
  });

  it("marks feedback, adds a note, and changes the limit, each with one log line", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    await db.query("insert into public.feedback (id, owner_id, kind, body) values ($1, $2, 'broke', 'Budget for Eating out says 0 but I logged lunch twice today.')", [FEEDBACK, AMA]);

    expect(await setFeedbackStatus("live", FEEDBACK, "seen")).toEqual({ ok: true, value: null });
    expect(await setFeedbackStatus("live", FEEDBACK, "seen")).toMatchObject({ ok: false, reason: "refused" });
    expect(await addFeedbackNote("live", FEEDBACK, "Looking at it.")).toEqual({ ok: true, value: null });
    expect(await setMonthlyLimit("live", 25)).toEqual({ ok: true, value: null });
    expect(await setMonthlyLimit("live", 25)).toMatchObject({ ok: false, reason: "refused" });

    expect((await db.query("select status, status_changed_at is not null as changed from public.feedback")).rows).toEqual([{ status: "seen", changed: true }]);
    expect((await db.query("select author_id::text, body from public.feedback_notes")).rows).toEqual([{ author_id: PYRO, body: "Looking at it." }]);
    expect((await db.query("select monthly_model_limit_usd::float8 as usd from public.team_settings")).rows).toEqual([{ usd: 25 }]);
    expect((await log()).map((row) => sentence(logEntry(row)!)).sort()).toEqual([
      "added a note to “Budget for Eating out says 0 but I…”",
      "changed the monthly limit to $25",
      "marked “Budget for Eating out says 0 but I…” as Seen",
    ]);
  });

  it("changes nothing and logs nothing for someone who isn't on the team", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    await db.query("insert into public.feedback (id, owner_id, body) values ($1, $2, 'Hello')", [FEEDBACK, AMA]);
    for (const access of [{ kind: "not_member" }, { kind: "signed_out" }]) {
      mocks.gate.mockResolvedValue(access);
      mocks.query.mockClear();
      for (const action of [
        () => letInByEmail("live", "kofi@example.com"), () => takeBack("live", "kofi@example.com"), () => sendAgain("live", "kofi@example.com"),
        () => setFeedbackStatus("live", FEEDBACK, "done"), () => addFeedbackNote("live", FEEDBACK, "hi"), () => setMonthlyLimit("live", 1),
      ]) {
        expect(await action()).toEqual({ ok: false, reason: "not_member", text: NOT_FOR_YOU });
      }
      expect(mocks.query).not.toHaveBeenCalled();
    }
    expect(await log()).toEqual([]);
    expect((await waitlist()).every((entry) => entry.state === "waiting")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
});
