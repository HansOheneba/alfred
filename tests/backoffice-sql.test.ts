import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

const PERSON = "00000000-0000-4000-8000-0000000000a1";

describe.skipIf(!hasPglite)("back office tables on an ephemeral PostgreSQL", () => {
  let db: Database;
  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, PERSON, "ama@example.com", "Ama");
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it("applies on top of every earlier migration, and again without harm", async () => {
    const { readFileSync } = await import("node:fs");
    await db.exec(readFileSync("supabase/migrations/20261203090000_back_office.sql", "utf8"));
    const tables = (await db.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema='public' and table_name in ('feedback_notes','team_log','model_calls','team_settings') order by 1")).rows;
    expect(tables.map((row) => row.name)).toEqual(["feedback_notes", "model_calls", "team_log", "team_settings"]);
  });

  it("adds round two's columns and log kinds, and applies again without harm", async () => {
    const { readFileSync } = await import("node:fs");
    await db.exec(readFileSync("supabase/migrations/20261203150000_back_office_round_two.sql", "utf8"));
    const columns = (await db.query<{ name: string }>("select column_name as name from information_schema.columns where table_schema='public' and column_name in ('declined_at','declined_email_sent_at','seen_email_sent_at','fixed_email_sent_at') order by 1")).rows;
    expect(columns.map((row) => row.name)).toEqual(["declined_at", "declined_email_sent_at", "fixed_email_sent_at", "seen_email_sent_at"]);
    await db.exec("insert into public.team_members (profile_id) values ('" + PERSON + "') on conflict do nothing");
    await db.query("insert into public.team_log (actor_id, kind, subject) values ($1, 'declined_many', '2 people')", [PERSON]);
    await expect(db.query("insert into public.team_log (actor_id, kind, subject) values ($1, 'anything', 'x')", [PERSON])).rejects.toThrow();
    await db.exec("delete from public.team_log");
  });

  it("starts with one settings row and a $20 monthly limit", async () => {
    expect((await db.query("select monthly_model_limit_usd::text as limit from public.team_settings")).rows).toEqual([{ limit: "20.00" }]);
    await expect(db.query("insert into public.team_settings (id) values (false)")).rejects.toThrow();
  });

  it("marks new feedback as new and only takes the three statuses", async () => {
    const [row] = (await db.query<{ status: string }>("insert into public.feedback (owner_id, body) values ($1, 'It broke') returning status", [PERSON])).rows;
    expect(row.status).toBe("new");
    await expect(db.query("update public.feedback set status = 'archived'")).rejects.toThrow();
  });

  it("keeps a call's record when its person is deleted, without the person", async () => {
    await db.query("insert into public.model_calls (owner_id, purpose, model, outcome) values ($1, 'chat', 'claude-haiku-5-5', 'ok')", [PERSON]);
    await db.query("delete from public.profiles where id = $1", [PERSON]);
    expect((await db.query("select owner_id from public.model_calls")).rows).toEqual([{ owner_id: null }]);
  });

  it("gives the browser roles no access to any of it", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      for (const table of ["feedback_notes", "team_log", "model_calls", "team_settings"]) {
        await expect(db.query(`select * from public.${table}`)).rejects.toThrow();
      }
      await db.exec("reset role");
    }
  });
});
