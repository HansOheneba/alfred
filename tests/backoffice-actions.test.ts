import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), gate: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { addFeedbackNote, letInByEmail, NOT_FOR_YOU, sendAgain, setFeedbackStatus, setMonthlyLimit, takeBack } from "@/lib/backoffice/team-action";
import { logEntry, sentence, type TeamLogRow } from "@/lib/backoffice/team-log";
import { WAITLIST_ROWS, waitlistEntry, type WaitlistRow } from "@/lib/backoffice/waitlist";
import { MARK_ACCOUNT_CREATED } from "@/lib/waitlist/invite";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

const PYRO = "00000000-0000-4000-8000-0000000000b1";
const HANS = "00000000-0000-4000-8000-0000000000b2";
const AMA = "00000000-0000-4000-8000-0000000000b3";
const FEEDBACK = "00000000-0000-4000-8000-0000000000c1";

describe("a waitlist row's state", () => {
  const at = (iso: string) => new Date(iso);
  it("is waiting, invited or joined, from the row alone", () => {
    const row: WaitlistRow = { email: "ama@example.com", created_at: at("2026-12-01T08:00:00Z"), invited_at: null, account_created_at: null };
    expect(waitlistEntry(row)).toEqual({ state: "waiting", email: "ama@example.com", joinedListAt: "2026-12-01T08:00:00.000Z" });
    expect(waitlistEntry({ ...row, invited_at: at("2026-12-02T08:00:00Z") })).toEqual({ state: "invited", email: "ama@example.com", invitedAt: "2026-12-02T08:00:00.000Z" });
    expect(waitlistEntry({ ...row, invited_at: at("2026-12-02T08:00:00Z"), account_created_at: at("2026-12-02T09:00:00Z") }))
      .toEqual({ state: "joined", email: "ama@example.com", invitedAt: "2026-12-02T08:00:00.000Z", accountCreatedAt: "2026-12-02T09:00:00.000Z" });
  });
});

describe.skipIf(!hasPglite)("team actions on an ephemeral PostgreSQL", () => {
  let db: Database;
  const log = async () => (await db.query<TeamLogRow>("select l.id::text, l.actor_id::text, p.preferred_name as actor_name, l.kind, l.subject, l.detail, l.created_at from public.team_log l join public.profiles p on p.id = l.actor_id order by l.created_at, l.id")).rows;
  const waitlist = async () => (await db.query<WaitlistRow>(WAITLIST_ROWS)).rows.map(waitlistEntry);

  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, PYRO, "pyro@example.com", "Pyro");
    await addPerson(db, HANS, "hans@example.com", "Hans");
    await db.query("insert into public.team_members (profile_id) values ($1), ($2)", [PYRO, HANS]);
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    mocks.query.mockImplementation(async (_settings: unknown, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows);
    mocks.gate.mockResolvedValue({ kind: "member", memberId: PYRO });
    await db.exec("delete from public.team_log; delete from public.feedback_notes; delete from public.feedback; delete from public.waitlist; update public.team_settings set monthly_model_limit_usd = 20;");
    await db.exec("delete from public.profiles where id not in ('" + PYRO + "','" + HANS + "'); delete from auth.users where id not in ('" + PYRO + "','" + HANS + "');");
    await db.query("insert into public.waitlist (email, created_at) values ('kofi@example.com', '2026-12-02T08:00:00Z'), ('esi@example.com', '2026-12-01T08:00:00Z')");
  });

  it("lets someone in once, emails them, and logs who did it", async () => {
    expect(await letInByEmail("kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: true } });
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")?.state).toBe("invited");
    expect(await letInByEmail("kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    const entries = (await log()).map(logEntry);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "let_in", actorName: "Pyro", email: "kofi@example.com", emailed: true });
    expect(sentence(entries[0]!)).toBe("let in kofi@example.com");
  });

  it("still lets them in when the email fails, and notes that it didn't send", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 500 }));
    expect(await letInByEmail("kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: false } });
    expect((await log())[0]).toMatchObject({ kind: "let_in", detail: { emailed: false } });
  });

  it("keeps the row once their account is made, and shows them as joined", async () => {
    await letInByEmail("kofi@example.com");
    await db.query(MARK_ACCOUNT_CREATED, ["kofi@example.com"]);
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")).toMatchObject({ state: "joined", email: "kofi@example.com" });
  });

  it("takes back an invite with no account yet, but never from someone who joined", async () => {
    await letInByEmail("kofi@example.com");
    await letInByEmail("esi@example.com");
    await db.query(MARK_ACCOUNT_CREATED, ["esi@example.com"]);
    mocks.gate.mockResolvedValue({ kind: "member", memberId: HANS });
    expect(await takeBack("esi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    expect(await takeBack("kofi@example.com")).toEqual({ ok: true, value: null });
    const states = Object.fromEntries((await waitlist()).map((entry) => [entry.email, entry.state]));
    expect(states).toEqual({ "kofi@example.com": "waiting", "esi@example.com": "joined" });
    const last = logEntry((await log()).at(-1)!)!;
    expect(last).toMatchObject({ kind: "took_back", actorName: "Hans" });
    expect(sentence(last)).toBe("took back the invite for kofi@example.com");
  });

  it("sends the invite again only to someone invited without an account", async () => {
    expect(await sendAgain("kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    await letInByEmail("kofi@example.com");
    expect(await sendAgain("kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: true } });
    expect(sentence(logEntry((await log()).at(-1)!)!)).toBe("sent the invite again to kofi@example.com");
  });

  it("marks feedback, adds a note, and changes the limit, each with one log line", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    await db.query("insert into public.feedback (id, owner_id, kind, body) values ($1, $2, 'broke', 'Budget for Eating out says 0 but I logged lunch twice today.')", [FEEDBACK, AMA]);

    expect(await setFeedbackStatus(FEEDBACK, "seen")).toEqual({ ok: true, value: null });
    expect(await setFeedbackStatus(FEEDBACK, "seen")).toMatchObject({ ok: false, reason: "refused" });
    expect(await addFeedbackNote(FEEDBACK, "Looking at it.")).toEqual({ ok: true, value: null });
    expect(await setMonthlyLimit(25)).toEqual({ ok: true, value: null });
    expect(await setMonthlyLimit(25)).toMatchObject({ ok: false, reason: "refused" });

    expect((await db.query("select status, status_changed_at is not null as changed from public.feedback")).rows).toEqual([{ status: "seen", changed: true }]);
    expect((await db.query("select author_id::text, body from public.feedback_notes")).rows).toEqual([{ author_id: PYRO, body: "Looking at it." }]);
    expect((await db.query("select monthly_model_limit_usd::float8 as usd from public.team_settings")).rows).toEqual([{ usd: 25 }]);
    expect((await log()).map((row) => sentence(logEntry(row)!))).toEqual([
      "marked “Budget for Eating out says 0 but I…” as Seen",
      "added a note to “Budget for Eating out says 0 but I…”",
      "changed the monthly limit to $25",
    ]);
  });

  it("changes nothing and logs nothing for someone who isn't on the team", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    await db.query("insert into public.feedback (id, owner_id, body) values ($1, $2, 'Hello')", [FEEDBACK, AMA]);
    for (const access of [{ kind: "not_member" }, { kind: "signed_out" }]) {
      mocks.gate.mockResolvedValue(access);
      mocks.query.mockClear();
      for (const action of [
        () => letInByEmail("kofi@example.com"), () => takeBack("kofi@example.com"), () => sendAgain("kofi@example.com"),
        () => setFeedbackStatus(FEEDBACK, "done"), () => addFeedbackNote(FEEDBACK, "hi"), () => setMonthlyLimit(1),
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
