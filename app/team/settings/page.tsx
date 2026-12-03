import { connection } from "next/server";
import { Suspense } from "react";

import { invite } from "../actions";
import { teamOnly } from "../gate";
import { returnTo, teamPlace } from "../place";
import { TeamLoading, TeamShell } from "../team-shell";
import { InviteSomeone, ThemeSwitch } from "./settings-controls";

type Props = { searchParams: Promise<{ source?: string }> };

export default function SettingsPage({ searchParams }: Props) {
  return <Suspense fallback={<TeamLoading current="settings" />}><Settings searchParams={searchParams} /></Suspense>;
}

async function Settings({ searchParams }: Props) {
  await connection();
  const place = await teamPlace((await searchParams).source);
  const gate = await teamOnly(returnTo(place, "settings"));
  if ("show" in gate) return gate.show;
  return (
    <TeamShell current="settings" place={place}>
      <section className="team-section" aria-label="Invite someone">
        <h2 className="team-title">Invite someone</h2>
        <InviteSomeone invite={invite.bind(null, place.source)} />
      </section>
      <section className="team-section" aria-label="Theme">
        <h2 className="team-title">Theme</h2>
        <ThemeSwitch saved={place.theme} />
      </section>
      <form action="/api/sign-out" method="post">
        <button type="submit" className="team-card team-signOut">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5C4 4.46957 4.21071 3.96086 4.58579 3.58579C4.96086 3.21071 5.46957 3 6 3H12V5H6V19H12V21H6C5.46957 21 4.96086 20.7893 4.58579 20.4142C4.21071 20.0391 4 19.5304 4 19V5Z" fill="currentColor" />
            <path d="M15.6 7.6L20 12L15.6 16.4L14.2 15L16.2 13H9V11H16.2L14.2 9L15.6 7.6Z" fill="currentColor" />
          </svg>
          Sign out
        </button>
      </form>
    </TeamShell>
  );
}
