"use client";

import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { AUDIENCE_LABEL, AUDIENCES, BODY_MAX, chosenPeople, deviceCount, peopleCount, SHOW_ME, SHOW_ME_LABEL, TITLE_MAX, type Audience, type Person, type Reach, type ShowMe } from "@/lib/backoffice/audience";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";
import { PeoplePicker } from "./people-picker";

type Draft = { title: string; body: string; audience: Audience; showMe: ShowMe; emails?: string[] };

/** The muted line beside Send: who and how many devices the current choice reaches. */
export function reachLine(audience: Audience, reach: Reach, chosen: Person[]): string {
  if (audience !== "person") return `Reaches ${deviceCount(reach[audience], audience)}`;
  if (!chosen.length) return "Reaches no one yet";
  const devices = chosen.reduce((sum, person) => sum + person.devices, 0);
  if (chosen.length === 1) return devices ? `Reaches their ${deviceCount(devices)}` : "No device yet. It goes to their chat.";
  return devices ? `Reaches ${peopleCount(chosen.length)} · ${deviceCount(devices)}` : `Reaches ${peopleCount(chosen.length)}, in their chat`;
}

/**
 * New announcement (Figma "Web / Team · Announcements"): a title, the message, who it goes to and
 * Send, which asks once. Choose people adds a picker of everyone's accounts. The action comes bound to the page's database.
 */
export function AnnouncementForm({ reach, people, announce }: {
  reach: Reach;
  people: Person[];
  announce: (draft: Draft) => Promise<ActionResult>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("everyone");
  const [picked, setPicked] = useState<string[]>([]);
  const [showMe, setShowMe] = useState<ShowMe>("nothing");
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const chosen = people.filter((person) => picked.includes(person.email));
  const ready = title.trim() && body.trim() && (audience === "person" ? chosen.length > 0 : reach[audience] > 0);
  const target = audience === "person" ? chosenPeople(picked) : deviceCount(reach[audience], audience);
  const send = () => start(async () => {
    const result = await announce({ title: title.trim(), body: body.trim(), audience, showMe, ...(audience === "person" ? { emails: picked } : {}) });
    if (!result.ok) { setError(result.text); return; }
    setAsking(false);
    setTitle(""); setBody(""); setPicked([]); setShowMe("nothing");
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
            <PeoplePicker people={people} picked={picked} onChange={setPicked} />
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
          <p role="status">{reachLine(audience, reach, chosen)}</p>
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
