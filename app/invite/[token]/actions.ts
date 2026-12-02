"use server";

import { readResendConfig } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { emailInvite, isInviteToken, MARK_INVITED } from "@/lib/waitlist/invite";
import { teamGate } from "@/lib/waitlist/team-gate";

export type InviteResult =
  | { kind: "sent"; email: string }
  | { kind: "not_emailed"; email: string }
  | { kind: "already" }
  | { kind: "error"; text: string };

/** Lets the person in and emails them, once. Pressing it again sends nothing. */
export async function sendInvite(token: string): Promise<InviteResult> {
  if (!isInviteToken(token)) return { kind: "error", text: "This invite link doesn’t work." };
  try {
    if (await teamGate() !== "member") return { kind: "error", text: "This invite link doesn’t work." };
  } catch (error) {
    logError("waitlist_invite_gate", error);
    return { kind: "error", text: "That didn’t go through. Try again in a minute." };
  }
  let email: string | undefined;
  try {
    const rows = await query<{ email: string }>(getDatabaseSettings(), MARK_INVITED, [token]);
    email = rows[0]?.email;
  } catch (error) {
    logError("waitlist_invite", error);
    return { kind: "error", text: "That didn’t go through. Try again in a minute." };
  }
  if (!email) return { kind: "already" };
  const resend = readResendConfig();
  const sent = resend
    ? await emailInvite(resend, email).catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }))
    : { ok: false as const, message: "email is not set up" };
  if (!sent.ok) {
    logError("waitlist_invite_email", new Error(sent.message));
    return { kind: "not_emailed", email };
  }
  return { kind: "sent", email };
}
