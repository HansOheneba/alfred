import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), gate: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ projectRef: "jcenaxceqynywmottkxu", host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { addFeedbackNote, deleteAccount, declineMany, declineOne, invite, letInByEmail, letInMany, markFeedback, NO_STAGING, NOT_FOR_YOU, remind, sendAgain, setMonthlyLimit, takeBack } from "@/lib/backoffice/team-action";
import { logEntry, sentence, type TeamLogRow } from "@/lib/backoffice/team-log";
import { WAITLIST_ROWS, waitlistEntry, type WaitlistRow } from "@/lib/backoffice/waitlist";
import { MARK_ACCOUNT_CREATED } from "@/lib/waitlist/invite";
import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_PROJECT_REF } from "@/lib/config";
import { availableSources, pageSource, SOURCES, STAGING_APP_URL } from "@/lib/backoffice/sources";
import { INSERT_TEAM_LOG } from "@/lib/backoffice/team-action";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";
import { INVITE_EMAIL_SUBJECT, REMINDER_EMAIL_SUBJECT, TEAM_INVITE_EMAIL_SUBJECT } from "@/lib/email/invite-template";

const PYRO = "00000000-0000-4000-8000-0000000000b1";
const HANS = "00000000-0000-4000-8000-0000000000b2";
const AMA = "00000000-0000-4000-8000-0000000000b3";
const FEEDBACK = "00000000-0000-4000-8000-0000000000c1";

describe("a waitlist row's state", () => {
  const at = (iso: string) => new Date(iso);
  it("is waiting, invited, joined or declined, from the row alone", () => {
    const row: WaitlistRow = { email: "ama@example.com", created_at: at("2026-12-01T08:00:00Z"), invited_at: null, account_created_at: null, declined_at: null, declined_email_sent_at: null, unsent: false };
    expect(waitlistEntry(row)).toEqual({ state: "waiting", email: "ama@example.com", joinedListAt: "2026-12-01T08:00:00.000Z" });
    expect(waitlistEntry({ ...row, invited_at: at("2026-12-02T08:00:00Z") })).toEqual({ state: "invited", email: "ama@example.com", invitedAt: "2026-12-02T08:00:00.000Z", unsent: false });
    expect(waitlistEntry({ ...row, invited_at: at("2026-12-02T08:00:00Z"), account_created_at: at("2026-12-02T09:00:00Z") }))
      .toEqual({ state: "joined", email: "ama@example.com", invitedAt: "2026-12-02T08:00:00.000Z", accountCreatedAt: "2026-12-02T09:00:00.000Z" });
    expect(waitlistEntry({ ...row, declined_at: at("2026-12-02T10:00:00Z"), declined_email_sent_at: at("2026-12-02T10:00:01Z") }))
      .toEqual({ state: "declined", email: "ama@example.com", declinedAt: "2026-12-02T10:00:00.000Z", emailed: true });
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
    expect(await markFeedback("staging", FEEDBACK, "done")).toEqual({ ok: true, value: null });
    expect((await stagingDb.query("select author_id::text, body from public.feedback_notes")).rows).toEqual([{ author_id: PYRO, body: "Seen on staging." }]);
    expect((await log()).map((row) => logEntry(row)!.source)).toEqual(["staging", "staging", "staging"]);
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

  it("reminds someone let in that their account is ready, without saying they're off the waitlist", async () => {
    expect(await remind("live", "kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    await letInByEmail("live", "kofi@example.com");
    vi.mocked(fetch).mockClear();
    expect(await remind("live", "kofi@example.com")).toEqual({ ok: true, value: { email: "kofi@example.com", emailed: true } });
    const sent = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]!.body)) as { to: string[]; subject: string; text: string };
    expect(sent.subject).toBe(REMINDER_EMAIL_SUBJECT);
    expect(sent.text).toContain("your account is ready");
    expect(sent.text).not.toContain("off the waitlist");
    expect((await log()).map((row) => sentence(logEntry(row)!))).toContain("reminded kofi@example.com that their account is ready");
    await db.query(MARK_ACCOUNT_CREATED, ["kofi@example.com"]);
    expect(await remind("live", "kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
  });

  it("deletes someone's account for good, but never a teammate's", async () => {
    const KOFI = "00000000-0000-4000-8000-0000000000d1";
    await letInByEmail("live", "kofi@example.com");
    await addPerson(db, KOFI, "kofi@example.com", "Kofi");
    await db.query("insert into public.tracked_categories (owner_id, category) values ($1, 'Food')", [KOFI]);
    expect(await deleteAccount("live", "hans@example.com")).toMatchObject({ ok: false, reason: "refused" });
    expect(await deleteAccount("live", "nobody@example.com")).toMatchObject({ ok: false, reason: "refused" });
    expect(await deleteAccount("live", "kofi@example.com")).toEqual({ ok: true, value: null });
    expect((await db.query("select 1 from auth.users where id = $1", [KOFI])).rows).toHaveLength(0);
    expect((await db.query("select 1 from public.tracked_categories where owner_id = $1", [KOFI])).rows).toHaveLength(0);
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")).toBeUndefined();
    expect((await db.query("select 1 from auth.users where id = $1", [HANS])).rows).toHaveLength(1);
    expect((await log()).map((row) => sentence(logEntry(row)!))).toContain("deleted the account for kofi@example.com");
  });

  it("marks feedback, adds a note, and changes the limit, each with one log line", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    await db.query("insert into public.feedback (id, owner_id, kind, body) values ($1, $2, 'broke', 'Budget for Eating out says 0 but I logged lunch twice today.')", [FEEDBACK, AMA]);

    expect(await markFeedback("live", FEEDBACK, "seen")).toEqual({ ok: true, value: null });
    expect(await markFeedback("live", FEEDBACK, "seen")).toMatchObject({ ok: false, reason: "refused" });
    expect(await addFeedbackNote("live", FEEDBACK, "Looking at it.")).toEqual({ ok: true, value: null });
    expect(await setMonthlyLimit("live", 25)).toEqual({ ok: true, value: null });
    expect(await setMonthlyLimit("live", 25)).toMatchObject({ ok: false, reason: "refused" });

    expect((await db.query("select status, status_changed_at is not null as changed from public.feedback")).rows).toEqual([{ status: "seen", changed: true }]);
    expect((await db.query("select author_id::text, body from public.feedback_notes")).rows).toEqual([{ author_id: PYRO, body: "Looking at it." }]);
    expect((await db.query("select monthly_model_limit_usd::float8 as usd from public.team_settings")).rows).toEqual([{ usd: 25 }]);
    expect((await log()).map((row) => sentence(logEntry(row)!)).sort()).toEqual([
      "added a note to “Budget for Eating out says 0 but I…”",
      "changed the monthly limit to $25",
      "emailed Ama Mensah that their report was seen",
      "marked “Budget for Eating out says 0 but I…” as Seen",
    ]);
  });

  const sentEmails = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)) as { to: string[]; subject: string; text: string; html: string });
  const sentences = async () => (await log()).map((row) => sentence(logEntry(row)!)).sort();

  it("lets everyone waiting in at once, skipping anyone already in or declined, and does nothing more when pressed again", async () => {
    await db.query("insert into public.waitlist (email, declined_at) values ('kwesi@example.com', now())");
    await letInByEmail("live", "esi@example.com");
    vi.mocked(fetch).mockClear();
    const everyone = ["kofi@example.com", "esi@example.com", "kwesi@example.com"];
    expect(await letInMany("live", everyone, 0)).toEqual({ ok: true, value: { emails: ["kofi@example.com"], unsent: [] } });
    expect(sentEmails().map((email) => email.to)).toEqual([["kofi@example.com"]]);
    expect(await letInMany("live", everyone, 0)).toMatchObject({ ok: false, reason: "refused" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const states = Object.fromEntries((await waitlist()).map((entry) => [entry.email, entry.state]));
    expect(states).toEqual({ "kofi@example.com": "invited", "esi@example.com": "invited", "kwesi@example.com": "declined" });
    expect(await sentences()).toEqual(["let 1 person in", "let in esi@example.com"]);
  });

  it("marks who a bulk invite email didn't reach, so their row says so", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 500 })).mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await letInMany("live", ["kofi@example.com", "esi@example.com"], 0)).toEqual({ ok: true, value: { emails: ["esi@example.com", "kofi@example.com"], unsent: ["esi@example.com"] } });
    const rows = Object.fromEntries((await waitlist()).map((entry) => [entry.email, entry]));
    expect(rows["esi@example.com"]).toMatchObject({ state: "invited", unsent: true });
    expect(rows["kofi@example.com"]).toMatchObject({ state: "invited", unsent: false });
    expect(await sentences()).toEqual(["let 2 people in"]);
  });

  it("declines someone waiting with one kind email, and never sends it twice", async () => {
    expect(await declineOne("live", "kofi@example.com")).toEqual({ ok: true, value: null });
    expect(await declineOne("live", "kofi@example.com")).toMatchObject({ ok: false, reason: "refused" });
    const emails = sentEmails();
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: ["kofi@example.com"], subject: "Your spot on the Alfred waitlist" });
    expect(emails[0]!.text).toContain("The Alfred beta is small for now. We’ll be in touch when there’s room for you.");
    expect(emails[0]!.html).toContain("Hang tight");
    expect((await waitlist()).find((entry) => entry.email === "kofi@example.com")).toMatchObject({ state: "declined", emailed: true });
    expect(await sentences()).toEqual(["declined kofi@example.com"]);
  });

  it("declining someone invited takes back their invite, so they can't make an account", async () => {
    await letInByEmail("live", "kofi@example.com");
    expect(await declineOne("live", "kofi@example.com")).toEqual({ ok: true, value: null });
    expect((await db.query("select invited_at, declined_at is not null as declined from public.waitlist where email = 'kofi@example.com'")).rows).toEqual([{ invited_at: null, declined: true }]);
  });

  it("declines everyone waiting, and on a retry sends only the emails that didn't go", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 500 })).mockResolvedValue(new Response("{}", { status: 200 }));
    const everyone = ["esi@example.com", "kofi@example.com"];
    expect(await declineMany("live", everyone, 0)).toEqual({ ok: true, value: { emails: everyone, unsent: ["esi@example.com"] } });
    expect((await waitlist()).find((entry) => entry.email === "esi@example.com")).toMatchObject({ state: "declined", emailed: false });
    vi.mocked(fetch).mockClear();
    expect(await declineMany("live", everyone, 0)).toEqual({ ok: true, value: { emails: ["esi@example.com"], unsent: [] } });
    expect(sentEmails().map((email) => email.to)).toEqual([["esi@example.com"]]);
    expect(await declineMany("live", everyone, 0)).toMatchObject({ ok: false, reason: "refused" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await waitlist()).every((entry) => entry.state === "declined" && entry.emailed)).toBe(true);
  });

  it("invites someone from Settings, on the list or not, and only once", async () => {
    expect(await invite("live", "new@example.com")).toEqual({ ok: true, value: { email: "new@example.com", emailed: true } });
    expect(await invite("live", "new@example.com")).toMatchObject({ ok: false, reason: "refused" });
    expect(await invite("live", "kofi@example.com")).toMatchObject({ ok: true });
    // new@ never joined the waitlist, so is invited to try Alfred; kofi@ joined it, so is told they're off it.
    expect(sentEmails().map((email) => [email.to[0], email.subject])).toEqual([["new@example.com", TEAM_INVITE_EMAIL_SUBJECT], ["kofi@example.com", INVITE_EMAIL_SUBJECT]]);
    expect(sentEmails()[0]!.text).not.toContain("waitlist");
    expect((await waitlist()).filter((entry) => entry.state === "invited").map((entry) => entry.email).sort()).toEqual(["kofi@example.com", "new@example.com"]);
    expect(await sentences()).toEqual(["sent an invite to kofi@example.com", "sent an invite to new@example.com"]);
  });

  it("never invites an email that already has an account, and shows them as joined", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    expect(await invite("live", "ama@example.com")).toMatchObject({ ok: false, reason: "refused" });
    expect(fetch).not.toHaveBeenCalled();
    expect((await waitlist()).find((entry) => entry.email === "ama@example.com")?.state).toBe("joined");
    expect(await sendAgain("live", "ama@example.com")).toMatchObject({ ok: false, reason: "refused" });
  });

  it("sends someone invited from Settings the same invite again, never the waitlist one", async () => {
    await invite("live", "new@example.com");
    expect(await sendAgain("live", "new@example.com")).toMatchObject({ ok: true });
    expect(sentEmails().map((email) => email.subject)).toEqual([TEAM_INVITE_EMAIL_SUBJECT, TEAM_INVITE_EMAIL_SUBJECT]);
  });

  describe("marking feedback", () => {
    beforeEach(async () => {
      await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
      await db.query("insert into public.feedback (id, owner_id, kind, body) values ($1, $2, 'broke', 'Lunch shows twice.')", [FEEDBACK, AMA]);
      vi.mocked(fetch).mockClear();
    });

    it("emails the Seen email once, then the Fixed email once", async () => {
      expect(await markFeedback("live", FEEDBACK, "seen")).toEqual({ ok: true, value: null });
      expect(await markFeedback("live", FEEDBACK, "seen")).toMatchObject({ ok: false, reason: "refused" });
      expect(await markFeedback("live", FEEDBACK, "done")).toEqual({ ok: true, value: null });
      expect(await markFeedback("live", FEEDBACK, "done")).toMatchObject({ ok: false, reason: "refused" });
      const emails = sentEmails();
      expect(emails.map((email) => [email.to[0], email.subject])).toEqual([["ama@example.com", "We’ve seen your report"], ["ama@example.com", "It’s fixed"]]);
      expect(emails[0]!.text).toContain("“Lunch shows twice.”");
      expect(emails[0]!.text).toContain("We’ll email you again when it’s fixed.");
      expect(emails[1]!.html).toContain("Open Alfred");
      expect(await sentences()).toEqual([
        "emailed Ama Mensah that their report was fixed",
        "emailed Ama Mensah that their report was seen",
        "marked “Lunch shows twice” as Fixed",
        "marked “Lunch shows twice” as Seen",
      ]);
    });

    it("sends only the Fixed email when fixed straight from new", async () => {
      expect(await markFeedback("live", FEEDBACK, "done")).toEqual({ ok: true, value: null });
      expect(await markFeedback("live", FEEDBACK, "seen")).toMatchObject({ ok: false, reason: "refused" });
      expect(sentEmails().map((email) => email.subject)).toEqual(["It’s fixed"]);
      expect((await db.query("select status, seen_email_sent_at is null as no_seen from public.feedback")).rows).toEqual([{ status: "done", no_seen: true }]);
    });

    it("sends a failed email on the next press, and still only once", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 500 }));
      expect(await markFeedback("live", FEEDBACK, "seen")).toEqual({ ok: true, value: null });
      expect(await markFeedback("live", FEEDBACK, "seen")).toEqual({ ok: true, value: null });
      expect(await markFeedback("live", FEEDBACK, "seen")).toMatchObject({ ok: false, reason: "refused" });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(await sentences()).toEqual(["emailed Ama Mensah that their report was seen", "marked “Lunch shows twice” as Seen"]);
    });
  });

  it("changes nothing and logs nothing for someone who isn't on the team", async () => {
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah");
    await db.query("insert into public.feedback (id, owner_id, body) values ($1, $2, 'Hello')", [FEEDBACK, AMA]);
    for (const access of [{ kind: "not_member" }, { kind: "signed_out" }]) {
      mocks.gate.mockResolvedValue(access);
      mocks.query.mockClear();
      for (const action of [
        () => letInByEmail("live", "kofi@example.com"), () => takeBack("live", "kofi@example.com"), () => sendAgain("live", "kofi@example.com"),
        () => markFeedback("live", FEEDBACK, "done"), () => addFeedbackNote("live", FEEDBACK, "hi"), () => setMonthlyLimit("live", 1),
        () => letInMany("live", ["kofi@example.com"], 0), () => declineOne("live", "kofi@example.com"), () => declineMany("live", ["kofi@example.com"], 0),
        () => invite("live", "new@example.com"),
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
