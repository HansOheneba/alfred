import { openAccount } from "@/lib/accounts/settings-store";
import { NOT_INVITED } from "@/lib/auth/invites";
import { getDatabaseSettings } from "@/lib/env";
import { privateJSON } from "@/lib/notifications/http";

/**
 * Someone signed in who was never invited (Supabase can make a sign-in without
 * Alfred's invite check) gets the same refusal as everywhere else, instead of
 * changing reminders, answering check-ins or getting codes emailed to them.
 */
export async function notInvitedResponse(user: { id: string; email?: string | null }): Promise<Response | null> {
  return (await openAccount(getDatabaseSettings(), user)) === "not_invited" ? privateJSON({ ok: false, text: NOT_INVITED }, 403) : null;
}
