import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const OWNER = "00000000-0000-4000-8000-0000000000d1";
const OTHER = "00000000-0000-4000-8000-0000000000d2";

describe("Delete my data", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
    for (const file of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql")).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    for (const owner of [OWNER, OTHER]) {
      await db.query("insert into auth.users(id) values($1)", [owner]);
      await db.query("insert into profiles(id) values($1) on conflict do nothing", [owner]);
      await db.query(`insert into public.transactions(transaction_id,owner_id,user_id,created_at,transaction_date,type,amount,currency,category,description,payment_method,notes,status,updated_at,source_update_id)
        values(gen_random_uuid(),$1::uuid,$1::text,now(),current_date,'expense',10,'GHS','Groceries','Synthetic shop','','','active',now(),'synthetic:'||$1)`, [owner]);
      await db.query(`insert into public.budgets(budget_id,user_id,owner_id,period,category,amount,currency,created_at,updated_at)
        values(gen_random_uuid(),$1::text,$1::uuid,to_char(current_date,'YYYY-MM'),'Groceries',100,'GHS',now(),now())`, [owner]);
      await db.query("insert into conversations(owner_id) values($1) on conflict do nothing", [owner]);
      await db.query("insert into messages(conversation_id,owner_id,channel,role,body) select id,owner_id,'web','user','Spent 10 on groceries' from conversations where owner_id=$1", [owner]);
      await db.query("insert into chat_images(owner_id,client_id,mime,bytes) values($1,'00000000-0000-4000-8000-0000000000aa','image/jpeg','\\xffd8ff'::bytea)", [owner]);
    }
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  const count = async (table: string, owner: string) => Number((await db.query<{ n: string }>(`select count(*) n from ${table} where owner_id=$1`, [owner])).rows[0].n);

  it("clears their payments, budgets and chats, keeps their account, and leaves everyone else alone", async () => {
    const result = (await db.query<{ result: { status: string; removed: Record<string, number> } }>("select public.alfred_delete_owner_data($1::uuid) as result", [OWNER])).rows[0].result;
    expect(result.status).toBe("deleted");
    expect(result.removed).toMatchObject({ transactions: 1, budgets: 1, messages: 1, chat_images: 1 });
    for (const table of ["transactions", "budgets", "messages", "chat_images"]) {
      expect(await count(table, OWNER)).toBe(0);
      expect(await count(table, OTHER)).toBe(1);
    }
    expect((await db.query("select 1 from profiles where id=$1", [OWNER])).rows).toHaveLength(1);
    expect(await count("conversations", OWNER)).toBe(1);
  });

  it("does nothing for an owner without a profile", async () => {
    const result = (await db.query<{ result: { status: string } }>("select public.alfred_delete_owner_data($1::uuid) as result", ["00000000-0000-4000-8000-0000000000d3"])).rows[0].result;
    expect(result.status).toBe("missing");
  });
});
