import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { SupabaseSettings } from "@/lib/config";
import { convertSavedMoney, ratesInto, type Execute } from "@/lib/money/convert";

// Synthetic database, owner and rates only. No network is used.
const settings = {} as SupabaseSettings;
const OWNER = "00000000-0000-4000-8000-0000000000c1";
const OTHER = "00000000-0000-4000-8000-0000000000c2";

/** One USD buys 15 GHS and 0.9 EUR. */
function ratesFetch(rates: Record<string, number> = { USD: 1, GHS: 15, EUR: 0.9 }) {
  return vi.fn(async (url: string | URL | Request) => {
    expect(String(url)).toBe("https://open.er-api.com/v6/latest/USD");
    return Response.json({ result: "success", rates });
  }) as unknown as typeof fetch;
}

describe("today's rates", () => {
  it("says how much one unit of each source is worth in the target", async () => {
    expect(await ratesInto("USD", ["GHS", "EUR", "USD"], ratesFetch())).toEqual({ GHS: 1 / 15, EUR: 1 / 0.9 });
  });

  it("asks nothing when everything is already in the target", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    expect(await ratesInto("USD", ["USD"], fetchImpl)).toEqual({});
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("gives up when a rate is missing or the service fails", async () => {
    expect(await ratesInto("USD", ["XOF"], ratesFetch())).toBeNull();
    expect(await ratesInto("USD", ["GHS"], vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch)).toBeNull();
    expect(await ratesInto("USD", ["GHS"], vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe("moving saved money into a new currency", () => {
  let db: PGlite;
  const execute: Execute = async (_settings, sql, values = []) => (await db.query(sql, values)).rows as never;
  const one = async (sql: string, values: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, values)).rows;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    }
  }, 60_000);

  beforeEach(async () => {
    await db.exec("truncate auth.users cascade");
    for (const id of [OWNER, OTHER]) {
      await db.query("insert into auth.users(id) values($1::uuid)", [id]);
      await db.query("update public.profiles set currency='GHS', income_amount=3000 where id=$1::uuid", [id]);
      await db.query(`insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
        values(gen_random_uuid(),now(),current_date,$1::text,$1::uuid,'expense',150,'GHS','Food','Synthetic lunch','active',now(),'s1'),
              (gen_random_uuid(),now(),current_date,$1::text,$1::uuid,'expense',0.05,'GHS','Fees','Synthetic fee','active',now(),'s2')`, [id]);
      await db.query(`insert into public.budgets(budget_id,user_id,owner_id,period,category,amount,currency,created_at,updated_at)
        values(gen_random_uuid()::text,$1::text,$1::uuid,'2026-11','Food',1500,'GHS',now(),now())`, [id]);
      await db.query(`insert into public.savings_goals(goal_id,user_id,owner_id,name,target_amount,current_amount,currency,status,created_at,updated_at)
        values(gen_random_uuid()::text,$1::text,$1::uuid,'Synthetic laptop',7500,1500,'GHS','active',now(),now())`, [id]);
      await db.query("insert into public.bills(owner_id,name,next_date,amount,currency,cadence) values($1::uuid,'Synthetic streaming',current_date + 5,45,'GHS','monthly')", [id]);
      await db.query("insert into public.loans(owner_id,person,person_key,kind,amount,currency,occurred_at) values($1::uuid,'Synthetic friend','synthetic friend','lent',300,'GHS',now())", [id]);
    }
  });

  afterAll(async () => { await db?.close(); });

  it("converts payments, budgets, goals, bills, loans and income, and sets the currency", async () => {
    expect(await convertSavedMoney(settings, OWNER, "USD", { fetchImpl: ratesFetch(), execute })).toEqual({ ok: true, converted: 6 });

    expect((await one("select amount::text, currency from public.transactions where owner_id=$1::uuid order by description", [OWNER])))
      .toEqual([{ amount: "0.01", currency: "USD" }, { amount: "10.00", currency: "USD" }]);
    expect(await one("select amount::text, currency from public.budgets where owner_id=$1::uuid", [OWNER])).toEqual([{ amount: "100.00", currency: "USD" }]);
    expect(await one("select target_amount::text, current_amount::text, currency from public.savings_goals where owner_id=$1::uuid", [OWNER]))
      .toEqual([{ target_amount: "500.00", current_amount: "100.00", currency: "USD" }]);
    expect(await one("select amount::text, currency from public.bills where owner_id=$1::uuid", [OWNER])).toEqual([{ amount: "3.00", currency: "USD" }]);
    expect(await one("select amount::text, currency from public.loans where owner_id=$1::uuid", [OWNER])).toEqual([{ amount: "20.00", currency: "USD" }]);
    expect(await one("select currency, income_amount::text from public.profiles where id=$1::uuid", [OWNER])).toEqual([{ currency: "USD", income_amount: "200.00" }]);
  });

  it("leaves everyone else's money alone", async () => {
    await convertSavedMoney(settings, OWNER, "USD", { fetchImpl: ratesFetch(), execute });
    expect(await one("select distinct currency from public.transactions where owner_id=$1::uuid", [OTHER])).toEqual([{ currency: "GHS" }]);
    expect(await one("select currency, income_amount::text from public.profiles where id=$1::uuid", [OTHER])).toEqual([{ currency: "GHS", income_amount: "3000.00" }]);
  });

  it("brings back payments a currency switch had hidden", async () => {
    // The profile already says USD, but its payments were saved in GHS.
    await db.query("update public.profiles set currency='USD' where id=$1::uuid", [OWNER]);
    expect(await convertSavedMoney(settings, OWNER, "USD", { fetchImpl: ratesFetch(), execute })).toMatchObject({ ok: true });
    expect(await one("select distinct currency from public.transactions where owner_id=$1::uuid", [OWNER])).toEqual([{ currency: "USD" }]);
    // Income was already in USD terms, so it isn't converted again.
    expect(await one("select income_amount::text from public.profiles where id=$1::uuid", [OWNER])).toEqual([{ income_amount: "3000.00" }]);
  });

  it("does nothing and needs no rate when everything is already in that currency", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    expect(await convertSavedMoney(settings, OWNER, "GHS", { fetchImpl, execute })).toEqual({ ok: true, converted: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("changes nothing when the rate can't be read", async () => {
    const offline = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await convertSavedMoney(settings, OWNER, "USD", { fetchImpl: offline, execute })).toEqual({ ok: false, text: "Couldn’t get today’s rate for USD. Nothing was changed." });
    expect(await one("select distinct currency from public.transactions where owner_id=$1::uuid", [OWNER])).toEqual([{ currency: "GHS" }]);
    expect(await one("select currency from public.profiles where id=$1::uuid", [OWNER])).toEqual([{ currency: "GHS" }]);
  });

  it("changes nothing when a converted amount would be too large", async () => {
    // 1 USD = 0.000000000001 GHS makes the payments far bigger than a payment can hold.
    const huge = ratesFetch({ USD: 1, GHS: 0.000000000001 });
    expect(await convertSavedMoney(settings, OWNER, "USD", { fetchImpl: huge, execute })).toEqual({ ok: false, text: "Couldn’t move everything into USD. Nothing was changed." });
    expect(await one("select distinct currency from public.transactions where owner_id=$1::uuid", [OWNER])).toEqual([{ currency: "GHS" }]);
    expect(await one("select distinct currency from public.budgets where owner_id=$1::uuid", [OWNER])).toEqual([{ currency: "GHS" }]);
    expect(await one("select currency from public.profiles where id=$1::uuid", [OWNER])).toEqual([{ currency: "GHS" }]);
  });
});
