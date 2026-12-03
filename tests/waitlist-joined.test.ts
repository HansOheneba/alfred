import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { waitlistEntry, WAITLIST_ROWS, type WaitlistRow } from "@/lib/backoffice/waitlist";

const MIGRATIONS = ["supabase/migrations/20261203120000_terms_acceptance.sql", "supabase/migrations/20261203170000_waitlist_joined.sql"];

describe("the back office Waitlist after someone let in signs up", () => {
  it("shows them as joined, both people already in and anyone who signs up next", async () => {
    const db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text, created_at timestamptz not null default now(), raw_user_meta_data jsonb);
      create table public.profiles (id uuid primary key references auth.users (id), preferred_name text not null default '');
      create table public.telegram_accounts (owner_id uuid primary key);
      create table public.conversations (owner_id uuid primary key);
      create table public.reminder_preferences (owner_id uuid primary key);
      create table public.team_log (kind text, subject text, detail jsonb, created_at timestamptz default now());
      create table public.waitlist (email text primary key, created_at timestamptz not null default now(), invited_at timestamptz, account_created_at timestamptz, declined_at timestamptz, declined_email_sent_at timestamptz);
      insert into public.waitlist (email, invited_at) values ('ama@example.com', now()), ('kofi@example.com', now()), ('esi@example.com', now());
    `);
    await db.exec(readFileSync(MIGRATIONS[0], "utf8"));
    await db.exec("create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();");
    // Signed up before this fix: the old trigger made the profile and left the row at invited.
    await db.exec(`insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'Ama@example.com')`);
    await db.exec(readFileSync(MIGRATIONS[1], "utf8"));
    await db.exec(`insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000002', 'kofi@example.com')`);
    const states = Object.fromEntries((await db.query<WaitlistRow>(WAITLIST_ROWS)).rows.map((row) => [row.email, waitlistEntry(row).state]));
    expect(states).toEqual({ "ama@example.com": "joined", "kofi@example.com": "joined", "esi@example.com": "invited" });
    await db.close();
  });
});
