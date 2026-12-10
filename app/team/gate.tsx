import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { logError } from "@/lib/log";
import { teamGate } from "@/lib/waitlist/team-gate";
import { TeamSignIn } from "./team-sign-in";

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
