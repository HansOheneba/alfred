import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseSettings } from "@/lib/config";
import { budgetAlertPayload } from "@/lib/notifications/push";
import { budgetAlertKind, budgetAlertText, deliverBudgetAlerts, loadBudgetAlerts, saveBudgetAlerts, type BudgetAlertSenders } from "@/lib/reminders/budget-alerts";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
const settings = {} as SupabaseSettings;
const at = (time: string, day = "2026-11-29") => new Date(`${day}T${time}:00Z`);

describe("when a budget alert is due", () => {
  it("nearly at 80%, over past the amount, each once", () => {
    expect(budgetAlertKind(7999, 10000, [])).toBeNull();
    expect(budgetAlertKind(8000, 10000, [])).toBe("nearly");
    expect(budgetAlertKind(9000, 10000, ["nearly"])).toBeNull();
    expect(budgetAlertKind(10000, 10000, ["nearly"])).toBeNull();
    expect(budgetAlertKind(10001, 10000, ["nearly"])).toBe("over");
    expect(budgetAlertKind(12000, 10000, [])).toBe("over");
    expect(budgetAlertKind(12000, 10000, ["over"])).toBeNull();
    expect(budgetAlertKind(9000, 10000, ["over"])).toBeNull();
    expect(budgetAlertKind(500, 0, [])).toBeNull();
  });

  it("says what's spent in plain words, with no advice", () => {
    expect(budgetAlertText("nearly", { category: "Food", spentMinor: 42000, budgetMinor: 50000, currency: "GHS" })).toBe("You've used 84% of your Food budget this month. GH₵80.00 left.");
    expect(budgetAlertText("nearly", { category: "Food", spentMinor: 49990, budgetMinor: 50000, currency: "GHS" })).toMatch(/^You've used 99%/);
    expect(budgetAlertText("over", { category: "Food", spentMinor: 54000, budgetMinor: 50000, currency: "GHS" })).toBe("You've gone over your Food budget this month by GH₵40.00.");
    expect(() => budgetAlertPayload("x", "bad id!")).toThrow();
    expect(budgetAlertPayload("Hi", "abc123").notification).toMatchObject({ tag: "alfred-budget-abc123" });
  });
});

describe("budget alert delivery", () => {
  const OWNER = "00000000-0000-4000-8000-0000000000e5";
  let db: PGlite;
  let telegram: ReturnType<typeof vi.fn<NonNullable<BudgetAlertSenders["telegram"]>>>;
  let push: ReturnType<typeof vi.fn<NonNullable<BudgetAlertSenders["pushAlert"]>>>;
  const senders = (): BudgetAlertSenders => ({ telegram, push: { config: { publicKey: "p", privateKey: "k", subject: "mailto:alfred@example.invalid" } }, pushAlert: push });

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    }
  }, 30_000);
  beforeEach(async () => {
    await db.exec("delete from public.transactions; delete from public.budgets; delete from public.budget_alert_sends; delete from auth.users;");
    await db.query("insert into auth.users(id,email) values($1::uuid,'ama@example.invalid')", [OWNER]);
    await db.query("update public.profiles set preferred_name='Ama', timezone='Africa/Accra', currency='GHS' where id=$1::uuid", [OWNER]);
    await db.query("update public.telegram_accounts set telegram_user_id=222, chat_id=333, locked_at=now() where owner_id=$1::uuid", [OWNER]);
    await db.query("insert into public.push_subscriptions(owner_id,endpoint_hash,subscription) values($1::uuid,$2,$3::jsonb)", [OWNER, "b".repeat(64), JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/synthetic", keys: { p256dh: "p", auth: "a" } })]);
    await db.query(`insert into public.budgets(budget_id,user_id,owner_id,period,category,amount,currency,created_at,updated_at)
      values('food-nov',$1::text,$1::uuid,'2026-11','Food',500,'GHS','2026-11-15T09:00:00Z','2026-11-15T09:00:00Z')`, [OWNER]);
    telegram = vi.fn<NonNullable<BudgetAlertSenders["telegram"]>>(async () => undefined);
    push = vi.fn<NonNullable<BudgetAlertSenders["pushAlert"]>>(async () => new Response(null, { status: 201 }));
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  });
  afterAll(async () => { await db?.close(); });

  const spend = (date: string, amount: number, category = "Food") => db.query(`insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
    values(gen_random_uuid(),now(),$2::date,$1::text,$1::uuid,'expense',$3,'GHS',$4,'Lunch','active',now(),'synthetic')`, [OWNER, date, amount, category]);
  const sends = async () => (await db.query<{ kind: string; channel: string }>("select kind, channel from public.budget_alert_sends order by kind, channel")).rows;

  it("sends nearly once, then over once, on push and Telegram", async () => {
    await spend("2026-11-16", 300);
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 0 });
    await spend("2026-11-20", 120);
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 2 });
    expect(telegram).toHaveBeenCalledWith(333, "You've used 84% of your Food budget this month. GH₵80.00 left.");
    expect(push.mock.calls[0][2]).toBe("You've used 84% of your Food budget this month. GH₵80.00 left.");
    expect(push.mock.calls[0][3]).toMatch(/^[0-9a-f]{16}$/);
    expect(await deliverBudgetAlerts({ settings, now: at("10:05"), senders: senders() })).toEqual({ sent: 0 });
    await spend("2026-11-25", 100);
    expect(await deliverBudgetAlerts({ settings, now: at("10:10"), senders: senders() })).toEqual({ sent: 2 });
    expect(telegram).toHaveBeenLastCalledWith(333, "You've gone over your Food budget this month by GH₵20.00.");
    expect(await deliverBudgetAlerts({ settings, now: at("11:00"), senders: senders() })).toEqual({ sent: 0 });
    expect(await sends()).toEqual([{ kind: "nearly", channel: "push" }, { kind: "nearly", channel: "telegram" }, { kind: "over", channel: "push" }, { kind: "over", channel: "telegram" }]);
  });

  it("counts from the day the budget was made, and only its own category", async () => {
    await spend("2026-11-03", 450);
    await spend("2026-11-16", 450, "Transport");
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 0 });
  });

  it("goes straight to over without a nearly one after it", async () => {
    await spend("2026-11-16", 600);
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 2 });
    expect(telegram).toHaveBeenCalledTimes(1);
    expect(telegram).toHaveBeenCalledWith(333, "You've gone over your Food budget this month by GH₵100.00.");
    expect(await deliverBudgetAlerts({ settings, now: at("10:05"), senders: senders() })).toEqual({ sent: 0 });
  });

  it("waits for the morning instead of buzzing at night", async () => {
    await spend("2026-11-16", 600);
    expect(await deliverBudgetAlerts({ settings, now: at("22:30"), senders: senders() })).toEqual({ sent: 0 });
    expect(await deliverBudgetAlerts({ settings, now: at("07:59", "2026-11-30") , senders: senders() })).toEqual({ sent: 0 });
    expect(await deliverBudgetAlerts({ settings, now: at("08:00", "2026-11-30"), senders: senders() })).toEqual({ sent: 2 });
  });

  it("only this month's budgets", async () => {
    await spend("2026-11-16", 600);
    expect(await deliverBudgetAlerts({ settings, now: at("10:00", "2026-12-01"), senders: senders() })).toEqual({ sent: 0 });
  });

  it("stays quiet when switched off, and is on until then", async () => {
    expect(await loadBudgetAlerts(settings, OWNER)).toBe(true);
    await saveBudgetAlerts(settings, OWNER, false);
    expect(await loadBudgetAlerts(settings, OWNER)).toBe(false);
    await spend("2026-11-16", 600);
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 0 });
    await saveBudgetAlerts(settings, OWNER, true);
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 2 });
  });

  it("tries again next run when a send fails", async () => {
    await spend("2026-11-16", 600);
    telegram.mockRejectedValueOnce(new Error("down"));
    expect(await deliverBudgetAlerts({ settings, now: at("10:00"), senders: senders() })).toEqual({ sent: 1 });
    expect(await deliverBudgetAlerts({ settings, now: at("10:01"), senders: senders() })).toEqual({ sent: 1 });
    expect(telegram).toHaveBeenCalledTimes(2);
  });
});
