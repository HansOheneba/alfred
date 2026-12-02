import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildSystemPromptParts } from "@/lib/ai/prompts";
import type { SupabaseSettings } from "@/lib/config";
import { bracketFor, onboardingAnswersSchema, setupLines, trackedCategories, type OnboardingAnswers } from "@/lib/onboarding/answers";
import { loadOnboardingStatus, saveOnboarding } from "@/lib/onboarding/store";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { reminderText } from "@/lib/reminders/due";
import { checkInText, clock } from "@/app/onboarding/screens";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

// Every row here is synthetic; database calls go to an in-memory PostgreSQL.
const settings = {} as SupabaseSettings;
const OWNER = "00000000-0000-4000-8000-0000000000a1";

const answers = (change: Partial<OnboardingAnswers> = {}): OnboardingAnswers => ({
  incomeBracket: "5k_10k",
  incomeAmount: null,
  moneyPlaces: ["mobile_wallet", "cash"],
  investChoice: "planning",
  budgets: ["groceries", "eating", "rent"],
  checkIns: { morning: { enabled: true, time: "08:00" }, afternoon: { enabled: false, time: "13:30" }, evening: { enabled: true, time: "19:00" } },
  reminderStrength: "wont_let_go",
  ...change,
});

describe("onboarding answers", () => {
  it("places an exact income in its bracket", () => {
    expect(bracketFor(1999.99)).toBe("under_2k");
    expect(bracketFor(2000)).toBe("2k_5k");
    expect(bracketFor(9999)).toBe("5k_10k");
    expect(bracketFor(10000)).toBe("10k_20k");
    expect(bracketFor(20000)).toBe("over_20k");
  });

  it("keeps track of the picked categories once each, with no amounts", () => {
    // Groceries and eating out both land in Food.
    expect(trackedCategories(answers().budgets ?? [])).toEqual(["Food", "Rent & home"]);
    expect(trackedCategories(["data", "utilities"])).toEqual(["Utilities"]);
    expect(trackedCategories([])).toEqual([]);
  });

  it("accepts a full set of answers and rejects bad ones", () => {
    expect(onboardingAnswersSchema.safeParse(answers()).success).toBe(true);
    expect(onboardingAnswersSchema.safeParse(answers({ incomeAmount: "7000.50" })).success).toBe(true);
    for (const bad of [
      { moneyPlaces: [] },
      { moneyPlaces: ["cash", "cash"] },
      { budgets: ["rent", "rent"] },
      { incomeAmount: "0" },
      { incomeAmount: "-5" },
      { incomeAmount: "12.345" },
      { checkIns: { ...answers().checkIns, morning: { enabled: true, time: "25:00" } } },
      { reminderStrength: "loud" },
    ]) {
      expect(onboardingAnswersSchema.safeParse({ ...answers(), ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
    expect(onboardingAnswersSchema.safeParse({ ...answers(), extra: true }).success).toBe(false);
  });

  it("is complete with a name, a currency, check-in times and reminder strength alone", () => {
    expect(onboardingAnswersSchema.safeParse(FIVE_SCREENS).success).toBe(true);
    // Check-in times and reminder strength are still required.
    expect(onboardingAnswersSchema.safeParse({ preferredName: "Kasia", currency: "PLN", reminderStrength: "wont_let_go" }).success).toBe(false);
    expect(onboardingAnswersSchema.safeParse({ preferredName: "Kasia", currency: "PLN", checkIns: FIVE_SCREENS.checkIns }).success).toBe(false);
  });

});

/** What the five screens send: no income, no places, no investments, no budget picks. */
const FIVE_SCREENS: OnboardingAnswers = {
  preferredName: "Kasia",
  currency: "PLN",
  checkIns: { morning: { enabled: true, time: "08:00" }, afternoon: { enabled: true, time: "13:00" }, evening: { enabled: false, time: "19:00" } },
  reminderStrength: "wont_let_go",
};

describe("what Alfred is told about onboarding", () => {
  const facts = { onboarded: true, incomeBracket: "5k_10k" as const, incomeAmount: null, moneyPlaces: ["bank" as const, "mobile_wallet" as const, "cash" as const] };

  it("writes the answers as plain lines", () => {
    expect(setupLines(facts, "GHS")).toEqual([
      "What the user told you when they joined. Use it to size advice and read their payments; don't recite it back:",
      "Monthly income: roughly GHS 5k to 10k.",
      "Keeps money in a bank account, a mobile wallet and cash.",
    ]);
    expect(setupLines({ ...facts, incomeAmount: "7000.00", moneyPlaces: ["cash"] }, "NGN").slice(1)).toEqual([
      "Monthly income: NGN 7000.00.",
      "Keeps money in cash.",
    ]);
  });

  it("says nothing for someone who joined through the five screens", () => {
    expect(setupLines({ onboarded: true, incomeBracket: null, incomeAmount: null, moneyPlaces: [] }, "PLN")).toEqual([]);
  });

  it("says nothing for people who skipped onboarding", () => {
    expect(setupLines(undefined, "GHS")).toEqual([]);
    expect(setupLines({ onboarded: true, incomeBracket: null, incomeAmount: null, moneyPlaces: [] }, "GHS")).toEqual([]);
  });

  it("keeps the answers in the cached part of the prompt", () => {
    const setup = setupLines(facts, "GHS");
    const [stable, perTurn] = buildSystemPromptParts({ today: "2026-11-29", timezone: "Africa/Accra", currency: "GHS", recent: [], setup });
    for (const line of setup) {
      expect(stable).toContain(line);
      expect(perTurn).not.toContain(line);
    }
  });
});

describe("check-in copy", () => {
  it("matches what the reminders send", () => {
    for (const name of ["", "Ama"]) {
      expect(checkInText("morning", name)).toBe(reminderText("morning", name));
      expect(checkInText("afternoon", name)).toBe(reminderText("commute", name));
      expect(checkInText("evening", name)).toBe(reminderText("evening", name));
    }
    expect(reminderText("evening", "")).toBe("Evening check-in. How did today go?");
  });

  it("shows times on a 12-hour clock", () => {
    expect(clock("00:05")).toBe("12:05 AM");
    expect(clock("13:00")).toBe("1:00 PM");
    expect(clock("12:30")).toBe("12:30 PM");
  });
});

describe("saving onboarding on an ephemeral synthetic PostgreSQL", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb);`);
    // An account made before onboarding existed: the migration counts it as onboarded.
    const directory = new URL("../supabase/migrations/", import.meta.url);
    const names = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
    for (const name of names) {
      if (name === "20261129090000_onboarding.sql") await db.query("insert into auth.users(id) values('00000000-0000-4000-8000-0000000000b2'::uuid)");
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    }
  }, 30_000);
  beforeEach(async () => {
    await db.exec("delete from public.budgets; delete from public.tracked_categories; delete from auth.users where id <> '00000000-0000-4000-8000-0000000000b2'::uuid");
    await db.query("insert into auth.users(id) values($1::uuid)", [OWNER]);
    await db.query("update public.profiles set currency='GHS', timezone='Africa/Accra', preferred_name='Ama' where id=$1::uuid", [OWNER]);
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  });
  afterAll(async () => { await db?.close(); });

  it("counts existing accounts as onboarded and new ones as not", async () => {
    expect(await loadOnboardingStatus(settings, "00000000-0000-4000-8000-0000000000b2")).toMatchObject({ onboarded: true });
    expect(await loadOnboardingStatus(settings, OWNER)).toEqual({ onboarded: false, currency: "GHS" });
  });

  it("saves the profile, check-ins and tracked categories in one statement, with no budget amounts", async () => {
    const now = new Date("2026-11-30T23:30:00Z");
    const saved = await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ incomeAmount: "12000.00", incomeBracket: "5k_10k" }), now });
    // The read of currency, then the single write.
    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(saved).toEqual({ tracked: ["Food", "Rent & home"] });

    const profile = (await db.query<Record<string, unknown>>("select income_bracket, income_amount::text, money_places, invest_choice, onboarded_at from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    // An exact amount decides the bracket, whatever the slider said.
    expect(profile).toMatchObject({ income_bracket: "10k_20k", income_amount: "12000.00", money_places: ["mobile_wallet", "cash"] });
    expect(profile.onboarded_at).toBeInstanceOf(Date);

    const reminders = (await db.query<Record<string, unknown>>("select morning_enabled, morning_minute, commute_enabled, commute_minute, evening_enabled, evening_minute, reminder_strength from public.reminder_preferences where owner_id=$1::uuid", [OWNER])).rows[0];
    expect(reminders).toEqual({ morning_enabled: true, morning_minute: 480, commute_enabled: false, commute_minute: 810, evening_enabled: true, evening_minute: 1140, reminder_strength: "wont_let_go" });

    // Tracked with no limit: no budget, and so no amount, is made.
    expect((await db.query("select 1 from public.budgets where owner_id=$1::uuid", [OWNER])).rows).toEqual([]);
    const tracked = (await db.query<{ category: string }>("select category from public.tracked_categories where owner_id=$1::uuid order by category", [OWNER])).rows;
    expect(tracked).toEqual([{ category: "Food" }, { category: "Rent & home" }]);
  });

  it("saves the name they gave as what Alfred calls them", async () => {
    await db.query("update public.profiles set preferred_name='' where id=$1::uuid", [OWNER]);
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ preferredName: "  Mitch " }), now: new Date("2026-11-29T09:00:00Z") });
    const row = (await db.query<{ preferred_name: string }>("select preferred_name from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    expect(row.preferred_name).toBe("Mitch");
  });

  it("leaves the name empty when they skip it", async () => {
    await db.query("update public.profiles set preferred_name='' where id=$1::uuid", [OWNER]);
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ preferredName: "" }), now: new Date("2026-11-29T09:00:00Z") });
    const row = (await db.query<{ preferred_name: string }>("select preferred_name from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    expect(row.preferred_name).toBe("");
  });

  it("never clears a name they already have when they skip", async () => {
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers(), now: new Date("2026-11-29T09:00:00Z") });
    const row = (await db.query<{ preferred_name: string }>("select preferred_name from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    expect(row.preferred_name).toBe("Ama");
  });

  it("leaves a budget they already have alone, and keeps the first onboarding time", async () => {
    const first = new Date("2026-11-29T09:00:00Z");
    await db.query("insert into public.budgets (budget_id, user_id, owner_id, period, category, amount, currency, created_at, updated_at) values ('existing-rent', $1::text, $1::uuid, '2026-11', 'Rent & home', 999, 'GHS', now(), now())", [OWNER]);
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ budgets: ["rent"] }), now: first });
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ budgets: ["rent", "transport"] }), now: new Date("2026-11-29T10:00:00Z") });

    const budgets = (await db.query<{ category: string; amount: string }>("select category, amount::text from public.budgets where owner_id=$1::uuid order by category", [OWNER])).rows;
    expect(budgets).toEqual([{ category: "Rent & home", amount: "999.00" }]);
    const tracked = (await db.query<{ category: string }>("select category from public.tracked_categories where owner_id=$1::uuid order by category", [OWNER])).rows;
    expect(tracked).toEqual([{ category: "Rent & home" }, { category: "Transport" }]);
    const profile = (await db.query<{ onboarded_at: Date }>("select onboarded_at from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    expect(profile.onboarded_at.toISOString()).toBe(first.toISOString());
  });

  it("rejects an income the database won't hold", async () => {
    await expect(db.query("update public.profiles set income_amount=0 where id=$1::uuid", [OWNER])).rejects.toThrow();
    await expect(db.query("update public.profiles set money_places=array['crypto'] where id=$1::uuid", [OWNER])).rejects.toThrow();
  });

  it("saves the currency they chose first", async () => {
    const saved = await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ currency: "USD", budgets: ["rent"] }), now: new Date("2026-11-29T09:00:00Z") });
    expect(saved).toEqual({ tracked: ["Rent & home"] });
    expect((await db.query<{ currency: string }>("select currency from public.profiles where id=$1::uuid", [OWNER])).rows[0].currency).toBe("USD");
  });

  it("gives the profile Alfred loads the onboarding answers", async () => {
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers(), now: new Date("2026-11-29T09:00:00Z") });
    const profile = await createSupabaseAccountDirectory(settings).loadOwner(OWNER);
    expect(profile?.setup).toEqual({ onboarded: true, incomeBracket: "5k_10k", incomeAmount: null, moneyPlaces: ["mobile_wallet", "cash"] });
  });
  it("finishes a new account from the five screens, in their currency, with nothing tracked and no budget", async () => {
    await db.query("update public.profiles set preferred_name='' where id=$1::uuid", [OWNER]);
    const saved = await saveOnboarding({ settings, ownerId: OWNER, answers: FIVE_SCREENS, now: new Date("2026-12-02T09:00:00Z") });
    expect(saved).toEqual({ tracked: [] });
    expect(await loadOnboardingStatus(settings, OWNER)).toEqual({ onboarded: true, currency: "PLN" });
    const profile = (await db.query<Record<string, unknown>>("select preferred_name, income_bracket, income_amount, money_places from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    expect(profile).toMatchObject({ preferred_name: "Kasia", income_bracket: null, income_amount: null });
    const reminders = (await db.query<Record<string, unknown>>("select morning_enabled, commute_enabled, evening_enabled, reminder_strength from public.reminder_preferences where owner_id=$1::uuid", [OWNER])).rows[0];
    expect(reminders).toEqual({ morning_enabled: true, commute_enabled: true, evening_enabled: false, reminder_strength: "wont_let_go" });
    expect((await db.query("select 1 from public.tracked_categories where owner_id=$1::uuid", [OWNER])).rows).toEqual([]);
    expect((await db.query("select 1 from public.budgets where owner_id=$1::uuid", [OWNER])).rows).toEqual([]);
    // Alfred's instructions get nothing about income or where they keep money.
    const loaded = await createSupabaseAccountDirectory(settings).loadOwner(OWNER);
    expect(setupLines(loaded?.setup, "PLN")).toEqual([]);
  });

  it("keeps what an earlier onboarding saved when the five screens run without it", async () => {
    await saveOnboarding({ settings, ownerId: OWNER, answers: answers({ incomeAmount: "12000.00" }), now: new Date("2026-11-29T09:00:00Z") });
    await saveOnboarding({ settings, ownerId: OWNER, answers: { ...FIVE_SCREENS, currency: undefined }, now: new Date("2026-12-02T09:00:00Z") });
    const profile = (await db.query<Record<string, unknown>>("select income_bracket, income_amount::text, money_places from public.profiles where id=$1::uuid", [OWNER])).rows[0];
    expect(profile).toMatchObject({ income_bracket: "10k_20k", income_amount: "12000.00", money_places: ["mobile_wallet", "cash"] });
  });
});
