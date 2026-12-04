"use client";

import { useEffect, useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { AUDIENCE_LABEL, AUDIENCES, BODY_MAX, phoneCount, SHOW_ME, SHOW_ME_LABEL, TITLE_MAX, type Audience, type PersonReach, type Reach, type ShowMe } from "@/lib/backoffice/audience";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";

type Draft = { title: string; body: string; audience: Audience; showMe: ShowMe; email?: string };

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** The muted line beside Send: how many phones the current choice reaches. */
export function reachLine(audience: Audience, reach: Reach, person: PersonReach | null): string {
  if (audience !== "person") return `Reaches ${phoneCount(reach[audience], audience)}`;
  if (!person) return "Reaches one person";
  if (!person.found) return "There’s no account with that email.";
  return person.phones ? `Reaches their ${phoneCount(person.phones)}` : "No phone yet. It goes to their chat.";
}

/**
 * New announcement (Figma "Web / Team · Announcements"): a title, the message, who it goes to and
 * Send, which asks once. One person adds an email field. The actions come bound to the page's database.
 */
export function AnnouncementForm({ reach, announce, personReach }: {
  reach: Reach;
  announce: (draft: Draft) => Promise<ActionResult>;
  personReach: (email: string) => Promise<PersonReach | null>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("everyone");
  const [email, setEmail] = useState("");
  const [showMe, setShowMe] = useState<ShowMe>("nothing");
  const [person, setPerson] = useState<{ email: string; reach: PersonReach } | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const typed = email.trim().toLowerCase();
  useEffect(() => {
    if (audience !== "person" || !looksLikeEmail(typed)) return;
    let current = true;
    const timer = setTimeout(() => {
      void personReach(typed).then((found) => { if (current && found) setPerson({ email: typed, reach: found }); });
    }, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [audience, typed, personReach]);

  const checked = audience === "person" && person?.email === typed ? person.reach : null;
  const ready = title.trim() && body.trim() && (audience === "person" ? checked?.found : reach[audience] > 0);
  const target = audience === "person" ? typed : phoneCount(reach[audience], audience);
  const send = () => start(async () => {
    const result = await announce({ title: title.trim(), body: body.trim(), audience, showMe, ...(audience === "person" ? { email: typed } : {}) });
    if (!result.ok) { setError(result.text); return; }
    setAsking(false);
    setTitle(""); setBody(""); setEmail(""); setPerson(null); setShowMe("nothing");
  });

  return (
    <>
      <form className="team-card team-announce" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); if (ready) { setError(null); setAsking(true); } }}>
        <input className="team-field" type="text" name="title" placeholder="Title" aria-label="Title" autoComplete="off" maxLength={TITLE_MAX} required value={title} onChange={(event) => setTitle(event.target.value)} />
        <textarea className="team-field" name="message" placeholder="What do you want to tell people?" aria-label="Message" maxLength={BODY_MAX} required value={body} onChange={(event) => setBody(event.target.value)} />
        <fieldset className="team-sendTo">
          <legend>Send to</legend>
          <div className="team-switch" role="group" aria-label="Send to">
            {AUDIENCES.map((option) => (
              <button key={option} type="button" aria-pressed={audience === option} onClick={() => setAudience(option)}>{AUDIENCE_LABEL[option]}</button>
            ))}
          </div>
          {audience === "person" ? (
            <input className="team-field" type="email" name="email" placeholder="name@example.com" aria-label="Email" autoComplete="off" maxLength={320} required value={email} onChange={(event) => setEmail(event.target.value)} />
          ) : null}
        </fieldset>
        <fieldset className="team-sendTo team-showMe">
          <legend>Show me opens</legend>
          <div className="team-switch" role="group" aria-label="Show me opens">
            {SHOW_ME.map((option) => (
              <button key={option} type="button" aria-pressed={showMe === option} onClick={() => setShowMe(option)}>{SHOW_ME_LABEL[option]}</button>
            ))}
          </div>
        </fieldset>
        <div className="team-sendRow">
          <p role="status">{reachLine(audience, reach, checked)}</p>
          <button type="submit" className={buttonClassName({ variant: "primary" })} disabled={!ready || busy}>Send</button>
        </div>
      </form>
      <Confirm
        open={asking} busy={busy} error={error}
        title={`Send “${title.trim()}” to ${target}?`}
        confirm="Send"
        onConfirm={send} onClose={() => setAsking(false)}
      />
    </>
  );
}
