import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { clock, fullWhen, listWhen } from "@/lib/backoffice/dates";
import { chipLabel, FEEDBACK_STATUSES, isFeedbackStatus, KIND_BADGE, marksFrom, type FeedbackStatus } from "@/lib/backoffice/feedback";
import { loadFeedback, loadTeam } from "@/lib/backoffice/reads";
import type { FeedbackKind } from "@/lib/feedback/send";
import { getDatabaseSettings } from "@/lib/env";
import { addFeedbackNote, markFeedback } from "../actions";
import { teamOnly } from "../gate";
import { databaseOf, teamPlace } from "../place";
import { BackLink } from "../back-link";
import { tabHref, TeamLoading, TeamShell } from "../team-shell";
import { AddNote, MarkButtons } from "./feedback-controls";
import { FeedbackEmpty } from "./feedback-empty";

type Props = { searchParams: Promise<{ status?: string; id?: string; source?: string }> };

export default function FeedbackPage({ searchParams }: Props) {
  return <Suspense fallback={<TeamLoading current="feedback" />}><Feedback searchParams={searchParams} /></Suspense>;
}

function KindBadge({ kind }: { kind: FeedbackKind | null }) {
  if (!kind) return null;
  const badge = KIND_BADGE[kind];
  return <span className={`team-badge team-badge--${badge.tone}`}>{badge.label}</span>;
}

async function Feedback({ searchParams }: Props) {
  await connection();
  const params = await searchParams;
  const place = await teamPlace(params.source);
  const gate = await teamOnly();
  if ("show" in gate) return gate.show;
  const status: FeedbackStatus = isFeedbackStatus(params.status) ? params.status : "new";
  const team = await loadTeam(getDatabaseSettings());
  const database = databaseOf(place);
  const page = await loadFeedback(database.settings, database.storage, team, status, params.id ?? null);
  const now = new Date();
  const selected = page.selected;
  const href = (next: { status?: FeedbackStatus; id?: string }) => tabHref(place, "feedback", { status: next.status ?? status, id: next.id });
  // On a phone, an item asked for by id opens on its own screen; the list is its own screen too.
  const open = Boolean(params.id && selected);
  return (
    <TeamShell current="feedback" place={place} alone={open} lead={open ? <BackLink href={href({})} /> : undefined}>
      <div className="team-feedbackBody" data-open={open} data-empty={page.items.length ? undefined : "true"}>
        <div className="team-feedbackList">
          <nav className="team-chips" aria-label="Status">
            {FEEDBACK_STATUSES.map((option) => (
              <Link key={option} href={href({ status: option })} aria-current={option === status ? "true" : undefined}>
                {chipLabel(option, page.counts[option])}
              </Link>
            ))}
          </nav>
          {page.items.map((item) => (
            <Link key={item.id} href={href({ id: item.id })} className="team-card team-feedbackItem" aria-current={item.id === selected?.id ? "true" : undefined}>
              <div><KindBadge kind={item.kind} /><span className="team-caption">{listWhen(item.createdAt, now)}</span></div>
              <p>{item.body}</p>
              <span className="team-caption">{item.senderName}</span>
            </Link>
          ))}
          {page.items.length ? null : <FeedbackEmpty status={status} />}
        </div>
        {selected ? (
          <article className="team-card team-feedbackDetail" aria-label="Feedback">
            <div className="team-feedbackHead">
              <KindBadge kind={selected.kind} />
              <span className="team-caption team-feedbackWhen">{listWhen(selected.createdAt, now)}</span>
            </div>
            <div className="team-from">
              <strong>
                {selected.senderName}
                {selected.senderEmail && selected.senderEmail !== selected.senderName
                  ? <><span className="team-fromSep"> · </span><span className="team-fromEmail">{selected.senderEmail}</span></>
                  : null}
              </strong>
              <span className="team-caption">{[fullWhen(selected.createdAt, now), selected.device].filter(Boolean).join(" · ")}</span>
            </div>
            <p className="team-body">{selected.body}</p>
            {selected.screenshotUrls.length ? (
              <div className="team-shots">
                {selected.screenshotUrls.map((url, index) => url
                  // Signed links last five minutes and come from storage, so Next's image optimiser isn't used.
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <a key={index} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Screenshot ${index + 1}`} width={120} height={240} /></a>
                  : <span key={index} role="img" aria-label={`Screenshot ${index + 1}`} />)}
              </div>
            ) : null}
            <MarkButtons
              key={`${selected.id}:${selected.status}`} marks={marksFrom(selected.status)}
              mark={markFeedback.bind(null, place.source, selected.id)}
              // After a mark the item moves to its new list; keep it open there.
              hrefs={{ seen: href({ status: "seen", id: selected.id }), done: href({ status: "done", id: selected.id }) }}
            />
            <div className="team-divider" />
            <h2 className="team-title">Team notes</h2>
            {selected.notes.map((note) => (
              <div key={note.id} className="team-note">
                <span>{note.authorName} · {clock(note.createdAt)}</span>
                <p>{note.body}</p>
              </div>
            ))}
            <AddNote key={selected.id} add={addFeedbackNote.bind(null, place.source, selected.id)} />
          </article>
        ) : null}
      </div>
    </TeamShell>
  );
}
