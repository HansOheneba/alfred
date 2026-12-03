import { connection } from "next/server";
import { Suspense } from "react";

import { loadWaitlist } from "@/lib/backoffice/reads";
import { shortDay } from "@/lib/backoffice/dates";
import type { WaitlistEntry } from "@/lib/backoffice/waitlist";
import { letIn, sendAgain, takeBack } from "../actions";
import { teamOnly } from "../gate";
import { databaseOf, returnTo, teamPlace } from "../place";
import { TeamLoading, TeamShell } from "../team-shell";
import { WaitlistActions } from "./waitlist-actions";

type Props = { searchParams: Promise<{ source?: string }> };

export default function WaitlistPage({ searchParams }: Props) {
  return <Suspense fallback={<TeamLoading current="waitlist" />}><Waitlist searchParams={searchParams} /></Suspense>;
}

async function Waitlist({ searchParams }: Props) {
  await connection();
  const place = await teamPlace((await searchParams).source);
  const gate = await teamOnly(returnTo(place, "waitlist"));
  if ("show" in gate) return gate.show;
  const entries = await loadWaitlist(databaseOf(place).settings);
  const actions = { letIn: letIn.bind(null, place.source), sendAgain: sendAgain.bind(null, place.source), takeBack: takeBack.bind(null, place.source) };
  const of = <S extends WaitlistEntry["state"]>(state: S) => entries.filter((entry): entry is Extract<WaitlistEntry, { state: S }> => entry.state === state);
  const waiting = of("waiting"), invited = of("invited"), joined = of("joined");
  return (
    <TeamShell current="waitlist" place={place}>
      <div className="team-counts">
        <Count label="Waiting" value={waiting.length} />
        <Count label="Invited" value={invited.length} />
        <Count label="Joined" value={joined.length} />
      </div>
      {waiting.length ? (
        <List title="Waiting">
          {waiting.map((entry) => (
            <Row key={entry.email} email={entry.email} caption={`Joined the list ${shortDay(entry.joinedListAt)}`}>
              <WaitlistActions email={entry.email} state="waiting" actions={actions} />
            </Row>
          ))}
        </List>
      ) : null}
      {invited.length ? (
        <List title="Invited">
          {invited.map((entry) => (
            <Row key={entry.email} email={entry.email} caption={`Invited ${shortDay(entry.invitedAt)} · ${entry.unsent ? "the email didn’t send" : "no account yet"}`}>
              <WaitlistActions email={entry.email} state="invited" actions={actions} />
            </Row>
          ))}
        </List>
      ) : null}
      {joined.length ? (
        <List title="Joined">
          {joined.map((entry) => (
            <Row key={entry.email} email={entry.email} caption={`Invited ${shortDay(entry.invitedAt)} · account made ${shortDay(entry.accountCreatedAt)}`} />
          ))}
        </List>
      ) : null}
    </TeamShell>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return <div className="team-card team-count"><span>{label}</span><span>{value.toLocaleString("en-GB")}</span></div>;
}

function List({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="team-section" aria-label={title}>
      <h2 className="team-title">{title}</h2>
      <div className="team-card team-rows">{children}</div>
    </section>
  );
}

function Row({ email, caption, children }: { email: string; caption: string; children?: React.ReactNode }) {
  return (
    <div className="team-row">
      <div><strong>{email}</strong><span className="team-caption">{caption}</span></div>
      {children}
    </div>
  );
}
