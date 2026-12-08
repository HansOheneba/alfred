"use client";

import { BADGE_ICONS } from "@/app/dashboard/milestones-card";
import { Icon } from "@/app/onboarding/parts";
import { WEEKLY_GOAL, type MilestoneNote } from "@/lib/milestones/progress";
import "./milestone-card.css";

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayName = (date: string) => DAY[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** Milestones in chat, under Alfred's answer to a check-in. `fresh` plays the stamp once, as it arrives. */
export function MilestoneCard({ note, fresh }: { note: MilestoneNote; fresh: boolean }) {
  return note.kind === "week" ? <WeekCard note={note} fresh={fresh} /> : <GoalCard note={note} fresh={fresh} />;
}

function WeekCard({ note, fresh }: { note: Extract<MilestoneNote, { kind: "week" }>; fresh: boolean }) {
  const latest = note.done[note.done.length - 1];
  return (
    <section className={`alfred-milestone week${fresh ? " fresh" : ""}`} aria-label={note.title}>
      <div className="alfred-milestone-top">
        <span>This week</span>
        {note.chip ? <span className={`alfred-milestone-chip ${note.chip.tone}`}><Icon name="fire" />{note.chip.text}</span> : null}
      </div>
      <ol className="alfred-milestone-days" aria-hidden="true">
        {weekOf(latest).map((date) => {
          const done = note.done.includes(date);
          return (
            <li key={date} className={done ? date === latest ? "done latest" : "done" : undefined}>
              <span className="stamp">{done ? <Icon name="check" /> : null}</span>
              <span className="day">{dayName(date)}</span>
            </li>
          );
        })}
      </ol>
      <h3>{note.title}</h3>
      <p>{note.sub}</p>
    </section>
  );
}

/** Monday to Sunday of the week a day falls in. */
function weekOf(date: string): string[] {
  const day = new Date(`${date}T00:00:00Z`);
  const monday = day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000;
  return Array.from({ length: 7 }, (_, index) => new Date(monday + index * 86_400_000).toISOString().slice(0, 10));
}

function GoalCard({ note, fresh }: { note: Extract<MilestoneNote, { kind: "goal" }>; fresh: boolean }) {
  return (
    <section className={`alfred-milestone goal${fresh ? " fresh" : ""}`} aria-label={note.title}>
      <div className="alfred-milestone-medal" aria-hidden="true">
        <i className="glow" />
        {[0, 1, 2, 3, 4, 5].map((spark) => <i key={spark} className={`spark s${spark}`} />)}
        <span><Icon name={note.badge ? BADGE_ICONS[note.badge] : "calendar-check"} /></span>
      </div>
      <h3>{note.title}</h3>
      <p>{note.sub}</p>
      {note.title === "Weekly goal reached" ? (
        <ol className="alfred-milestone-pips" aria-hidden="true">
          {Array.from({ length: WEEKLY_GOAL }, (_, index) => <li key={index}><Icon name="check" /></li>)}
        </ol>
      ) : null}
    </section>
  );
}
