import { connection } from "next/server";
import { z } from "zod";

import { loadAccountSettings, openAccount, saveAccountSettings, type AccountSettings } from "@/lib/accounts/settings-store";
import { NOT_INVITED } from "@/lib/auth/invites";
import type { SupabaseSettings } from "@/lib/config";
import { loadNewsEmails } from "@/lib/email/news";
import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { loadMilestonesOn } from "@/lib/milestones/store";
import { loadBudgetAlerts } from "@/lib/reminders/budget-alerts";
import { getAuthUser } from "@/lib/supabase/session";
import { appSettings } from "@/lib/web/app-settings";

const settingsBody = z.object({
  preferredName: z.string().trim().max(80),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  timezone: z.string().trim().min(1).max(80),
  communicationPreference: z.enum(["concise", "detailed"]),
  financialGoals: z.string().max(2000),
  telegramUserId: z.string().max(20),
  telegramLocked: z.boolean(),
  morningEnabled: z.boolean(),
  commuteEnabled: z.boolean(),
  eveningEnabled: z.boolean(),
  morningTime: z.string(),
  commuteTime: z.string(),
  eveningTime: z.string(),
});

/** What the iPhone app changes, one or a few at a time. Everything left out keeps its saved value. */
const settingsPatch = settingsBody
  .pick({ preferredName: true, currency: true, morningEnabled: true, commuteEnabled: true, eveningEnabled: true, morningTime: true, commuteTime: true, eveningTime: true })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0);

const readHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function readAppSettings(database: SupabaseSettings, user: { id: string; email: string | null; hasPassword: boolean }) {
  const [account, budgetAlerts, newsEmails, milestones] = await Promise.all([
    loadAccountSettings(database, user.id),
    loadBudgetAlerts(database, user.id).catch(() => true),
    loadNewsEmails(database, user.id).catch(() => true),
    loadMilestonesOn(database, user.id).catch(() => true),
  ]);
  return appSettings(account, user, { budgetAlerts, newsEmails, milestones });
}

export async function GET(): Promise<Response> {
  await connection();
  const user = await getAuthUser();
  if (!user) return Response.json({ ok: false, text: "Sign in first." }, { status: 401, headers: readHeaders });
  try {
    const database = getStudioSettings().supabase;
    if ((await openAccount(database, user)) === "not_invited") return Response.json({ ok: false, text: NOT_INVITED }, { status: 403, headers: readHeaders });
    return Response.json({ ok: true, ownerId: user.id, settings: await readAppSettings(database, user) }, { headers: readHeaders });
  } catch (error) {
    logError("settings_read", error);
    return Response.json({ ok: false, text: "Settings could not be loaded. Please try again." }, { status: 503, headers: readHeaders });
  }
}

export async function POST(request: Request): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return Response.json({ ok: false, text: "Sign in to change settings." }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ ok: false, text: "Those settings could not be read." }, { status: 400 });
  }
  const parsed = settingsBody.safeParse(json);
  if (!parsed.success) return Response.json({ ok: false, text: "Check the currency, name, and reminder times." }, { status: 400 });
  try {
    Intl.DateTimeFormat("en-US", { timeZone: parsed.data.timezone }).format(0);
  } catch {
    return Response.json({ ok: false, text: "That timezone is not recognized." }, { status: 400 });
  }

  const next: AccountSettings = parsed.data;
  try {
    if ((await openAccount(getStudioSettings().supabase, user)) === "not_invited") {
      return Response.json({ ok: false, text: NOT_INVITED }, { status: 403 });
    }
    const saved = await saveAccountSettings(getStudioSettings().supabase, user.id, next);
    if (!saved.ok) return Response.json({ ok: false, text: saved.message }, { status: 400 });
    const settings = await loadAccountSettings(getStudioSettings().supabase, user.id);
    return Response.json({ ok: true, settings });
  } catch (error) {
    logError("settings_save", error);
    return Response.json({ ok: false, text: "Those settings could not be saved." }, { status: 500 });
  }
}

/**
 * Changes some settings and keeps the rest, for the iPhone app, which shows only
 * part of the row. Saved the same way as POST, so a new currency converts what's
 * saved. Answers with what GET answers.
 */
export async function PATCH(request: Request): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return Response.json({ ok: false, text: "Sign in to change settings." }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ ok: false, text: "Those settings could not be read." }, { status: 400 });
  }
  const parsed = settingsPatch.safeParse(json);
  if (!parsed.success) return Response.json({ ok: false, text: "Check the currency, name, and reminder times." }, { status: 400 });

  try {
    const database = getStudioSettings().supabase;
    if ((await openAccount(database, user)) === "not_invited") return Response.json({ ok: false, text: NOT_INVITED }, { status: 403 });
    const saved = await saveAccountSettings(database, user.id, { ...(await loadAccountSettings(database, user.id)), ...parsed.data });
    if (!saved.ok) return Response.json({ ok: false, text: saved.message }, { status: 400 });
    return Response.json({ ok: true, ownerId: user.id, settings: await readAppSettings(database, user) }, { headers: readHeaders });
  } catch (error) {
    logError("settings_save", error);
    return Response.json({ ok: false, text: "Those settings could not be saved." }, { status: 500 });
  }
}
