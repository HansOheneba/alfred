import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/app/settings/actions", () => ({ setHomeScreen: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));

import { closeAccount } from "@/lib/accounts/close-account";
import { SettingsScreen } from "@/app/settings/settings-screen";
import type { AccountSettings } from "@/lib/accounts/settings-store";

const OWNER = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";
const account = { preferredName: "Ama", currency: "GHS", timezone: "Africa/Accra" } as unknown as AccountSettings;
const settings = (start?: "profile" | "account" | "close-account") =>
  renderToStaticMarkup(createElement(SettingsScreen, { initial: account, email: "ama@example.com", hasPassword: true, home: "chat", start }));

describe("Close my account", () => {
  beforeEach(() => mocks.query.mockReset());

  it("sits with Delete my data on the Account page, not in the Settings list or Your profile", () => {
    expect(settings()).not.toContain("Close my account");
    expect(settings()).not.toContain("Delete my data");
    expect(settings()).toContain(">Account<");
    expect(settings("profile")).not.toContain("Close my account");
    const page = settings("account");
    expect(page).toContain("Close my account");
    expect(page).toContain("Delete my data");
  });

  it("asks once before closing", () => {
    const html = settings("close-account");
    expect(html).toContain("Close your account?");
    expect(html).toContain("You can’t undo this.");
    expect(html).toContain(">Cancel<");
  });

  it("removes their own feedback screenshots first, then closes the account", async () => {
    mocks.query.mockResolvedValueOnce([{ screenshots: [`${OWNER}/f1/1.jpg`, `${OTHER}/f9/1.jpg`] }, { screenshots: null }]);
    mocks.query.mockResolvedValueOnce([{ result: { status: "closed" } }]);
    const remove = vi.fn(async () => {});
    await closeAccount({} as never, OWNER, remove);
    expect(remove).toHaveBeenCalledWith([`${OWNER}/f1/1.jpg`]);
    expect(mocks.query.mock.calls[1][1]).toContain("alfred_close_account");
  });

  it("changes nothing when the screenshots can't be removed", async () => {
    mocks.query.mockResolvedValueOnce([{ screenshots: [`${OWNER}/f1/1.jpg`] }]);
    await expect(closeAccount({} as never, OWNER, async () => { throw new Error("storage down"); })).rejects.toThrow("storage down");
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });

  it("removes the sign-in and everything hanging off it in the database, and only theirs", async () => {
    const db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create table public.profiles (id uuid primary key references auth.users (id) on delete cascade);
      create table public.transactions (id serial primary key, owner_id uuid references public.profiles (id));
      create table public.messages (id serial primary key, owner_id uuid not null references public.profiles (id) on delete cascade, body text);
      create table public.feedback (id serial primary key, owner_id uuid not null references public.profiles (id) on delete cascade, screenshots text[]);
      create table public.accounting_source_versions (owner_id uuid primary key, version bigint not null default 0);
      create table public.model_calls (id serial primary key, owner_id uuid references public.profiles (id) on delete set null);
      create table public.waitlist (email text primary key);
      insert into auth.users values ('${OWNER}', 'Ama@Example.com'), ('${OTHER}', 'kofi@example.com');
      insert into public.profiles values ('${OWNER}'), ('${OTHER}');
      insert into public.transactions (owner_id) values ('${OWNER}'), ('${OTHER}');
      insert into public.messages (owner_id, body) values ('${OWNER}', 'hi'), ('${OTHER}', 'hello');
      insert into public.feedback (owner_id) values ('${OWNER}');
      insert into public.accounting_source_versions values ('${OWNER}', 3), ('${OTHER}', 1);
      insert into public.model_calls (owner_id) values ('${OWNER}');
      insert into public.waitlist values ('ama@example.com'), ('kofi@example.com');
    `);
    await db.exec(readFileSync("supabase/migrations/20261130140000_delete_my_data.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261203130000_close_account.sql", "utf8"));
    const closed = await db.query<{ result: { status: string } }>(`select public.alfred_close_account('${OWNER}') as result`);
    expect(closed.rows[0].result.status).toBe("closed");
    const count = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0].n);
    expect(await count(`select count(*) as n from auth.users`)).toBe(1);
    expect(await count(`select count(*) as n from public.profiles`)).toBe(1);
    expect(await count(`select count(*) as n from public.transactions`)).toBe(1);
    expect(await count(`select count(*) as n from public.messages`)).toBe(1);
    expect(await count(`select count(*) as n from public.feedback`)).toBe(0);
    expect(await count(`select count(*) as n from public.accounting_source_versions`)).toBe(1);
    expect(await count(`select count(*) as n from public.model_calls where owner_id is null`)).toBe(1);
    expect((await db.query<{ email: string }>(`select email from public.waitlist`)).rows).toEqual([{ email: "kofi@example.com" }]);
    const again = await db.query<{ result: { status: string } }>(`select public.alfred_close_account('${OWNER}') as result`);
    expect(again.rows[0].result.status).toBe("missing");
    await db.close();
  });
});
