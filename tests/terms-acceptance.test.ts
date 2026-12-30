import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it, vi } from "vitest";

import { AuthForm } from "@/app/auth-form";
import { LEGAL_UPDATED, LEGAL_VERSION } from "@/app/beta/legal";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

const MIGRATION = "supabase/migrations/20261230220000_privacy_payment_texts.sql";

describe("agreeing to the Terms and Privacy", () => {
  it("says so on Create an account, with both pages a tap away", () => {
    const markup = renderToStaticMarkup(createElement(AuthForm, { mode: "sign-up" }));
    expect(markup).toContain("By continuing, you agree to the");
    expect(markup).toContain('href="/terms"');
    expect(markup).toContain('href="/privacy"');
  });

  it("says so on Welcome back too, after the other way to sign in, on both the code and password screens", () => {
    const code = renderToStaticMarkup(createElement(AuthForm, { mode: "sign-in" }));
    expect(code.indexOf("you agree to the")).toBeGreaterThan(code.indexOf("Sign in with a password"));
    const password = renderToStaticMarkup(createElement(AuthForm, { mode: "sign-in", preview: { screen: "credentials", method: "password", email: "ama@example.com", code: "" } }));
    expect(password.indexOf("you agree to the")).toBeGreaterThan(password.indexOf("Use an email code instead"));
  });

  it("shows the version's day as the pages' Last updated date", () => {
    expect(LEGAL_VERSION).toBe("2026-12-30");
    expect(LEGAL_UPDATED).toBe("30 December 2026");
  });

  it("records the version and time on every new profile, and nothing on older ones", async () => {
    const db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
      create table public.profiles (id uuid primary key references auth.users (id), preferred_name text not null default '');
      create table public.telegram_accounts (owner_id uuid primary key);
      create table public.conversations (owner_id uuid primary key);
      create table public.reminder_preferences (owner_id uuid primary key);
      insert into auth.users (id) values ('00000000-0000-0000-0000-000000000001');
      insert into public.profiles (id) values ('00000000-0000-0000-0000-000000000001');
    `);
    await db.exec("alter table public.profiles add column terms_version text, add column terms_accepted_at timestamptz; create table public.waitlist (email text, account_created_at timestamptz);");
    await db.exec(readFileSync(MIGRATION, "utf8"));
    await db.exec("create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();");
    await db.exec(`insert into auth.users (id, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000002', '{"preferred_name":"Ama"}')`);
    const rows = (await db.query<{ id: string; preferred_name: string; terms_version: string | null; terms_accepted_at: Date | null }>(
      "select id, preferred_name, terms_version, terms_accepted_at from public.profiles order by id",
    )).rows;
    expect(rows[0]).toMatchObject({ terms_version: null, terms_accepted_at: null });
    expect(rows[1]).toMatchObject({ preferred_name: "Ama", terms_version: LEGAL_VERSION });
    expect(rows[1].terms_accepted_at).toBeInstanceOf(Date);
    for (const table of ["telegram_accounts", "conversations", "reminder_preferences"]) {
      expect((await db.query(`select 1 from public.${table} where owner_id = '00000000-0000-0000-0000-000000000002'`)).rows).toHaveLength(1);
    }
    await db.close();
  });

  it("keeps the newest sign-up trigger on the version the pages show", () => {
    const latest = readdirSync("supabase/migrations")
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(`supabase/migrations/${name}`, "utf8"))
      .filter((sql) => sql.includes("function public.handle_new_user()"))
      .at(-1);
    expect(latest).toContain(`'${LEGAL_VERSION}', now()`);
  });
});
