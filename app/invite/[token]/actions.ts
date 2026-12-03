"use server";

import { letInByToken } from "@/lib/backoffice/team-action";
import { isInviteToken } from "@/lib/waitlist/invite";

export type InviteResult =
  | { kind: "sent"; email: string }
  | { kind: "not_emailed"; email: string }
  | { kind: "already" }
  | { kind: "error"; text: string };

/** Lets the person in and emails them, once. Pressing it again sends nothing. Logged like any team action. */
export async function sendInvite(token: string): Promise<InviteResult> {
  if (!isInviteToken(token)) return { kind: "error", text: "This invite link doesn’t work." };
  const result = await letInByToken(token);
  if (result.ok) return result.value.emailed ? { kind: "sent", email: result.value.email } : { kind: "not_emailed", email: result.value.email };
  if (result.reason === "not_member") return { kind: "error", text: "This invite link doesn’t work." };
  if (result.reason === "refused") return { kind: "already" };
  return { kind: "error", text: result.text };
}
