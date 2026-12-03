import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthForm } from "@/app/auth-form";
import { AuthScreen } from "@/app/components/auth-screen";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { FIND_BY_TOKEN, isInviteToken } from "@/lib/waitlist/invite";
import { teamGate, type TeamAccess } from "@/lib/waitlist/team-gate";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = {
  title: "Send invite · Alfred",
  robots: { index: false, follow: false },
};

type InviteProps = { params: Promise<{ token: string }> };

function Message({ heading, line }: { heading: string; line?: string }) {
  return (
    <AuthScreen>
      <div className="auth-swap" role="status">
        <header>
          <h1 className="auth-heading">{heading}</h1>
          {line ? <p className="auth-sub">{line}</p> : null}
        </header>
      </div>
    </AuthScreen>
  );
}

async function InviteContent({ params }: InviteProps) {
  const { token } = await params;
  // Read at request time: whether they're invited changes when the team presses the button.
  await connection();
  if (!isInviteToken(token)) return <Message heading="This invite link doesn’t work" />;
  // Only a signed-in team member sees who is waiting or lets them in. Signing in brings them back here.
  let gate: TeamAccess["kind"];
  try {
    gate = (await teamGate()).kind;
  } catch (error) {
    logError("waitlist_invite_gate", error);
    return <Message heading="Alfred couldn’t open this" line="Try again in a minute." />;
  }
  if (gate === "signed_out") return <AuthForm mode="sign-in" returnTo={`/invite/${token}`} />;
  if (gate === "not_member") return <Message heading="This invite link doesn’t work" />;
  let row: { email: string; invited_at: string | null } | undefined;
  try {
    row = (await query<{ email: string; invited_at: string | null }>(getDatabaseSettings(), FIND_BY_TOKEN, [token]))[0];
  } catch (error) {
    logError("waitlist_invite_page", error);
    return <Message heading="Alfred couldn’t open this" line="Try again in a minute." />;
  }
  if (!row) return <Message heading="This invite link doesn’t work" line="They may already have an account." />;
  if (row.invited_at) return <Message heading="Already invited" line={row.email} />;
  return <AuthScreen><InviteForm token={token} email={row.email} /></AuthScreen>;
}

/** The team's "Let them in" button from a waitlist alert lands here. */
export default function InvitePage({ params }: InviteProps) {
  return (
    <Suspense fallback={null}>
      <InviteContent params={params} />
    </Suspense>
  );
}
