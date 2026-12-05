import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** A credential-free in-memory PostgreSQL with every migration applied, for the back office's SQL tests. */
export interface Database {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

export const pgliteModule = process.env.ALFRED_PGLITE_MODULE ?? resolve("node_modules/@electric-sql/pglite/dist/index.js");
export const hasPglite = existsSync(pgliteModule);

export async function migratedDatabase(): Promise<Database> {
  const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(pgliteModule).href) as { PGlite: new () => Database };
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, banned_until timestamptz, created_at timestamptz default now());
    create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade);`);
  const directory = resolve("supabase/migrations");
  // " 2.sql" files are iCloud's duplicates, never real migrations.
  for (const name of readdirSync(directory).filter((name) => name.endsWith(".sql") && !/ \d+\.sql$/.test(name)).sort()) {
    await db.exec(readFileSync(resolve(directory, name), "utf8"));
  }
  return db;
}

/** One person with an account: a sign-in user and its profile. */
export async function addPerson(db: Database, id: string, email: string, name = "", createdAt = "2026-11-20T10:00:00Z") {
  await db.query("insert into auth.users(id, email, created_at) values ($1, $2, $3)", [id, email, createdAt]);
  await db.query("insert into public.profiles(id, preferred_name, created_at) values ($1, $2, $3) on conflict (id) do update set preferred_name = excluded.preferred_name, created_at = excluded.created_at", [id, name, createdAt]);
}
