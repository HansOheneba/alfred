import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

import { CODE_TRIES, passHolder, redeemTeamCode, sendTeamCode } from "@/lib/backoffice/team-pass";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

const PYRO = "00000000-0000-4000-8000-0000000000b1";
const AMA = "00000000-0000-4000-8000-0000000000b3";
const settings = {} as never;
const resend = { apiKey: "test-key", from: "Alfred <alfred@example.com>" };

describe.skipIf(!hasPglite)("the back office's own sign-in", () => {
  let db: Database;
  const sent: { to: string; subject: string }[] = [];
  const fetchStub = vi.fn(async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)) as { to: string; subject: string });
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const codeIn = (index: number) => /^(\d{6})/.exec(sent[index].subject)![1];
  const backdate = () => db.query("update public.team_sign_in_codes set sent_at = now() - interval '1 minute'");

  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, PYRO, "pyro@example.com", "Pyro");
    await addPerson(db, AMA, "ama@example.com", "Ama");
    await db.query("insert into public.team_members (profile_id) values ($1)", [PYRO]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    sent.length = 0;
    await db.query("delete from public.team_sign_in_codes");
    await db.query("delete from public.team_passes");
    mocks.query.mockImplementation(async (_settings: unknown, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows);
  });

  it("emails a code only to a team member, and the code gives that device a pass", async () => {
    await sendTeamCode(settings, resend, "ama@example.com", fetchStub);
    await sendTeamCode(settings, resend, "nobody@example.com", fetchStub);
    expect(sent).toHaveLength(0);

    await sendTeamCode(settings, resend, " Pyro@Example.com ", fetchStub);
    expect(sent).toHaveLength(1);
    expect([sent[0].to].flat()).toEqual(["pyro@example.com"]);

    const redeemed = await redeemTeamCode(settings, "pyro@example.com", codeIn(0));
    expect(redeemed?.pass).toBeTruthy();
    expect(await passHolder(settings, redeemed!.pass)).toBe(PYRO);
    // Only hashes are kept.
    const stored = (await db.query<{ token_hash: string }>("select token_hash from public.team_passes")).rows;
    expect(stored.map((row) => row.token_hash)).not.toContain(redeemed!.pass);
    // The code works once.
    expect(await redeemTeamCode(settings, "pyro@example.com", codeIn(0))).toBeNull();
  });

  it("stops a code after too many wrong tries", async () => {
    await sendTeamCode(settings, resend, "pyro@example.com", fetchStub);
    const right = codeIn(0);
    const wrong = right === "000000" ? "111111" : "000000";
    for (let tries = 0; tries < CODE_TRIES; tries += 1) expect(await redeemTeamCode(settings, "pyro@example.com", wrong)).toBeNull();
    expect(await redeemTeamCode(settings, "pyro@example.com", right)).toBeNull();
  });

  it("doesn't send codes back to back, and a new code replaces the old one", async () => {
    await sendTeamCode(settings, resend, "pyro@example.com", fetchStub);
    await sendTeamCode(settings, resend, "pyro@example.com", fetchStub);
    expect(sent).toHaveLength(1);
    await backdate();
    await sendTeamCode(settings, resend, "pyro@example.com", fetchStub);
    expect(sent).toHaveLength(2);
    if (codeIn(0) !== codeIn(1)) expect(await redeemTeamCode(settings, "pyro@example.com", codeIn(0))).toBeNull();
    expect(await redeemTeamCode(settings, "pyro@example.com", codeIn(1))).not.toBeNull();
  });

  it("lets nobody in with a cut-off, expired or made-up pass, or once they're off the team", async () => {
    await sendTeamCode(settings, resend, "pyro@example.com", fetchStub);
    const { pass } = (await redeemTeamCode(settings, "pyro@example.com", codeIn(0)))!;
    expect(await passHolder(settings, undefined)).toBeNull();
    expect(await passHolder(settings, "made-up")).toBeNull();

    await db.query("update public.team_passes set expires_at = now() - interval '1 second'");
    expect(await passHolder(settings, pass)).toBeNull();
    await db.query("update public.team_passes set expires_at = now() + interval '1 day', revoked_at = now()");
    expect(await passHolder(settings, pass)).toBeNull();
    await db.query("update public.team_passes set revoked_at = null");
    expect(await passHolder(settings, pass)).toBe(PYRO);

    await db.query("delete from public.team_members where profile_id = $1", [PYRO]);
    expect(await passHolder(settings, pass)).toBeNull();
    await db.query("insert into public.team_members (profile_id) values ($1)", [PYRO]);
  });
});
