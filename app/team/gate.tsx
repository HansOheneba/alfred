import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { AuthForm } from "@/app/auth-form";
import { logError } from "@/lib/log";
import { teamGate } from "@/lib/waitlist/team-gate";

/**
 * Every team page checks the gate itself before it reads anything: signed out
 * signs in and comes back, anyone not on the team gets a page that doesn't exist.
 * (A layout alone wouldn't do: Next renders a layout and its page side by side.)
 */
export async function teamOnly(returnTo: string): Promise<{ memberId: string } | { show: ReactNode }> {
  let access: Awaited<ReturnType<typeof teamGate>>;
  try {
    access = await teamGate();
  } catch (error) {
    logError("team_gate", error);
    notFound();
  }
  if (access.kind === "signed_out") return { show: <AuthForm mode="sign-in" returnTo={returnTo} /> };
  if (access.kind === "not_member") notFound();
  return { memberId: access.memberId };
}
