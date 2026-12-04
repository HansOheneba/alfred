import { connection } from "next/server";
import { Suspense } from "react";

import { loadReach, loadSent } from "@/lib/backoffice/announcements";
import { AUDIENCE_LABEL, phoneCount } from "@/lib/backoffice/audience";
import { sentWhen } from "@/lib/backoffice/dates";
import { announce, personReach } from "../actions";
import { teamOnly } from "../gate";
import { databaseOf, teamPlace } from "../place";
import { TeamLoading, TeamShell } from "../team-shell";
import { AnnouncementForm } from "./announcement-form";

/** Send waits for the pushes, which stop by 40 seconds; this is the room for the rest. */
export const maxDuration = 60;

type Props = { searchParams: Promise<{ source?: string }> };

export default function AnnouncementsPage({ searchParams }: Props) {
  return <Suspense fallback={<TeamLoading current="announcements" />}><Announcements searchParams={searchParams} /></Suspense>;
}

async function Announcements({ searchParams }: Props) {
  await connection();
  const place = await teamPlace((await searchParams).source);
  const gate = await teamOnly();
  if ("show" in gate) return gate.show;
  const { settings } = databaseOf(place);
  const [reach, sent] = await Promise.all([loadReach(settings), loadSent(settings)]);
  const now = new Date();
  return (
    <TeamShell current="announcements" place={place}>
      <section className="team-section" aria-label="New announcement">
        <h2 className="team-title">New announcement</h2>
        <AnnouncementForm reach={reach} announce={announce.bind(null, place.source)} personReach={personReach.bind(null, place.source)} />
      </section>
      {sent.length ? (
        <section className="team-section" aria-label="Sent">
          <h2 className="team-title">Sent</h2>
          <div className="team-card team-rows">
            {sent.map((item) => (
              <div key={item.id} className="team-sentRow">
                <strong>{item.title}</strong>
                <span>{[sentWhen(item.sentAt, now), item.audience === "person" ? item.email ?? AUDIENCE_LABEL.person : AUDIENCE_LABEL[item.audience], phoneCount(item.delivered)].join(" · ")}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </TeamShell>
  );
}
