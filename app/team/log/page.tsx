import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { clock, dayKey, dayName } from "@/lib/backoffice/dates";
import { loadTeamLog } from "@/lib/backoffice/reads";
import { sentence, type TeamLogEntry } from "@/lib/backoffice/team-log";
import { getDatabaseSettings } from "@/lib/env";
import { teamOnly } from "../gate";
import { teamPlace } from "../place";
import { tabHref, TeamLoading, TeamShell } from "../team-shell";

type Props = { searchParams: Promise<{ who?: string; source?: string }> };

export default function LogPage({ searchParams }: Props) {
  return <Suspense fallback={<TeamLoading current="log" />}><Log searchParams={searchParams} /></Suspense>;
}

function PersonIcon() {
  return (
    <span className="team-personIcon" aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.5-8 5.5 0 .8.7 1.5 1.5 1.5h13c.8 0 1.5-.7 1.5-1.5 0-3-3.6-5.5-8-5.5Z" fill="currentColor" /></svg>
    </span>
  );
}

async function Log({ searchParams }: Props) {
  await connection();
  const { who, source } = await searchParams;
  // The log is always live; the source only carries on to the other tabs' links.
  const place = await teamPlace(source);
  const gate = await teamOnly();
  if ("show" in gate) return gate.show;
  const { members, entries } = await loadTeamLog(getDatabaseSettings(), who ?? null);
  const now = new Date();
  const days = new Map<string, TeamLogEntry[]>();
  for (const entry of entries) {
    const key = dayKey(entry.at);
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  const chosen = members.some((member) => member.id === who) ? who : undefined;
  return (
    <TeamShell current="log" place={place}>
      <nav className="team-chips" aria-label="Who">
        <Link href={tabHref(place, "log")} aria-current={chosen ? undefined : "true"}>Everyone</Link>
        {members.map((member) => (
          <Link key={member.id} href={tabHref(place, "log", { who: member.id })} aria-current={member.id === chosen ? "true" : undefined}>{member.name}</Link>
        ))}
      </nav>
      {[...days.values()].map((day) => (
        <section key={dayKey(day[0].at)} className="team-section" aria-label={dayName(day[0].at, now)}>
          <h2 className="team-title">{dayName(day[0].at, now)}</h2>
          <div className="team-card team-rows">
            {day.map((entry) => (
              <div key={entry.id} className="team-logRow">
                <PersonIcon />
                <p><b>{entry.actorName}</b> {sentence(entry)}{entry.source === "staging" ? " on staging" : ""}</p>
                <span className="team-caption">{clock(entry.at)}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </TeamShell>
  );
}
