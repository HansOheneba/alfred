"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Icon } from "@/app/onboarding/parts";
import type { IconName } from "@/app/onboarding/icons";
import { DAYS_IN_WEEK, type BadgeId, type Milestones } from "@/lib/milestones/progress";
import type { LoggedForYou } from "@/lib/milestones/store";
import "./milestones.css";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
export const BADGE_ICONS: Record<BadgeId, IconName> = { first_week: "calendar-check", checkins_7: "star", streak_4: "fire" };

/** The day the stamp last played, so it fills in once, not every time Home opens. */
const SEEN = "alfred:milestones:stamped";

export type MilestonesHome = { progress: Milestones; loggedForYou: LoggedForYou[] };

/** Milestones on Home: this week's three goal days, the streak and the badges. */
export function MilestonesCard({ progress, loggedForYou }: MilestonesHome) {
  const [opening, setOpening] = useState(false);
  const card = useRef<HTMLElement>(null);
  const { week, today, daysThisWeek, goalReached, chip, badges } = progress;
  const todayDone = week.some((day) => day.date === today && day.done);

  // Today's stamp fills in the first time Home opens after it's earned, then sits still.
  useEffect(() => {
    if (!todayDone) return;
    try {
      if (window.localStorage.getItem(SEEN) === today) return;
      window.localStorage.setItem(SEEN, today);
    } catch { return; }
    card.current?.classList.add("fresh");
  }, [today, todayDone]);

  return (
    <section className="card ms" aria-labelledby="home-milestones" ref={card}>
      <div className="ms-top">
        <h2 id="home-milestones">Milestones</h2>
        {chip ? <span className={`ms-chip ${chip.tone}`}><Icon name="fire" />{chip.text}</span> : null}
      </div>
      <div className="ms-count">
        <span className="ms-label">This week</span>
        <p>
          <b>{daysThisWeek}</b> <span>of {DAYS_IN_WEEK} days</span>
          {goalReached ? <em className="ms-reached"><Icon name="check-circle" />Goal reached</em> : null}
        </p>
      </div>
      <ol className="ms-week" aria-label={`${daysThisWeek} of ${DAYS_IN_WEEK} days checked in this week`}>
        {week.map((day, index) => {
          const isToday = day.date === today;
          const stamp = day.done
            ? <span className="ms-stamp done"><Icon name="check" /></span>
            : isToday
              ? <button type="button" className="ms-stamp open" aria-label="Check in for today" onClick={() => setOpening(true)}><Icon name="plus" /></button>
              : <span className="ms-stamp" />;
          return (
            <li key={day.date} className={isToday ? "today" : undefined} aria-current={isToday ? "date" : undefined}>
              <span className="ms-letter">{LETTERS[index]}</span>
              {stamp}
            </li>
          );
        })}
      </ol>
      <ul className="ms-badges">
        {badges.map((badge) => (
          <li key={badge.id} className={badge.earnedOn ? "earned" : undefined}>
            <span className={`ms-medal${badge.isNew ? " new" : ""}`}><Icon name={BADGE_ICONS[badge.id]} /></span>
            <b>{badge.name}</b>
            <small className={badge.isNew ? "new" : undefined}>{badge.earnedOn ? badge.isNew ? "New" : "Earned" : `${badge.progress} of ${badge.target}`}</small>
          </li>
        ))}
      </ul>
      {opening ? <TodaySheet loggedForYou={loggedForYou} onClose={() => setOpening(false)} /> : null}
    </section>
  );
}

/** Today's stamp, tapped: tell Alfred, say there's nothing, or say today's automatic payments look right. */
function TodaySheet({ loggedForYou, onClose }: { loggedForYou: LoggedForYou[]; onClose: () => void }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sheet.current?.querySelector<HTMLElement>("a,button")?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const answer = async (url: string, body: object) => {
    setSending(true);
    setFailed(false);
    try {
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error("not saved");
      onClose();
      router.refresh();
    } catch {
      setFailed(true);
      setSending(false);
    }
  };

  return (
    <div className="ms-scrim" onClick={onClose}>
      <div className="ms-sheet" role="dialog" aria-modal="true" aria-labelledby="ms-today" ref={sheet} onClick={(event) => event.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        <h2 id="ms-today">Today</h2>
        {loggedForYou.length ? (
          <>
            <span className="ms-label">Logged for you</span>
            <ul className="ms-logged">
              {loggedForYou.map((item) => (
                <li key={item.id}>
                  <span><b>{item.description}</b><small>{item.category} · {item.time}</small></span>
                  <em>{item.type === "expense" ? "−" : "+"}{item.currency} {item.amount}</em>
                </li>
              ))}
            </ul>
            <div className="ms-actions">
              <button type="button" className="primary" disabled={sending} onClick={() => answer("/api/milestones", { answer: "looks_right" })}>Looks right</button>
              <Link className="outline" href="/activity" onClick={onClose}>Fix something</Link>
            </div>
          </>
        ) : (
          <div className="ms-choices">
            <Link href="/chat" onClick={onClose}><i><Icon name="chat-circle-dots" /></i>Tell Alfred</Link>
            <button type="button" disabled={sending} onClick={() => answer("/api/checkins", { answer: "nothing" })}><i><Icon name="check" /></i>Nothing to log</button>
          </div>
        )}
        {failed ? <p className="ms-failed" role="alert">That didn’t go through. Try again.</p> : null}
      </div>
    </div>
  );
}
