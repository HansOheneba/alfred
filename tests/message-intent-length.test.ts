import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
  for (const file of readdirSync("supabase/migrations").filter(file => file.endsWith(".sql")).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  await db.exec("create temp table saved_messages (like public.messages including defaults including constraints)");
}, 30_000);
afterAll(async () => { await db?.close(); });

const id = "00000000-0000-4000-8000-000000000000";
const fingerprint = "a".repeat(64);
const proposal = Buffer.from(JSON.stringify({ kind: "returned", originalId: id, returnBankMessageId: id, principalMinor: 999_999_999_999 })).toString("base64url");
const save = (intent: string) => db.query("insert into saved_messages(conversation_id, owner_id, channel, role, body, intent) values ($1, $1, 'web', 'assistant', 'reply', $2)", [id, intent]);

it("saves the refund replies Alfred writes after a payment text", async () => {
  await expect(save(`bank:resolution-select:${fingerprint}`)).resolves.toBeDefined();
  await expect(save(`bank:resolution:${proposal}:${fingerprint}`)).resolves.toBeDefined();
});

it("still refuses an unbounded intent", async () => {
  await expect(save("x".repeat(513))).rejects.toThrow(/messages_intent_check/);
});
