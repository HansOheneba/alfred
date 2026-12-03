import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { logError } from "@/lib/log";
import { teamGate } from "@/lib/waitlist/team-gate";
import { TeamSignIn } from "./team-sign-in";

/**
 * Every team page checks the gate itself before it reads anything: a device without a back-office pass gets the back office's own sign-in.
 * (A layout alone wouldn't do: Next renders a layout and its page side by side.)
 */
export async function teamOnly(): Promise<{ memberId: string } | { show: ReactNode }> {
  let access: Awaited<ReturnType<typeof teamGate>>;
  try {
    access = await teamGate();
  } catch (error) {
    logError("team_gate", error);
    notFound();
  }
  if (access.kind === "signed_out") return { show: <TeamSignIn /> };
  return { memberId: access.memberId };
}
