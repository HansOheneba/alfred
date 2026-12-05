"use client";

import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { AUDIENCE_LABEL, AUDIENCES, BODY_MAX, byEmail, CHANNEL_LABEL, CHANNELS, chosenPeople, deviceCount, emailCount, inApp, peopleCount, TITLE_MAX, type Audience, type Channel, type Person, type Reach } from "@/lib/backoffice/audience";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";
import { PeoplePicker } from "./people-picker";
import { Preview, type EmailPreview } from "./preview";

type Draft = { title: string; body: string; audience: Audience; channel: Channel; emails?: string[] };

/** What one send reaches, in app and by email. */
export function reachOf(audience: Audience, channel: Channel, reach: Reach, chosen: Person[]): { people: number; devices: number; emails: number } {
  const devices = !inApp(channel) ? 0 : audience === "person" ? chosen.reduce((sum, person) => sum + person.devices, 0) : reach.devices[audience];
  const emails = !byEmail(channel) ? 0 : audience === "person" ? chosen.filter((person) => person.news).length : reach.emails[audience];
  return { people: chosen.length, devices, emails };
}

/** The muted line beside Send: who and how many devices and emails the current choice reaches. */
export function reachLine(audience: Audience, channel: Channel, reach: Reach, chosen: Person[]): string {
  const { devices, emails } = reachOf(audience, channel, reach, chosen);
  const parts = [...(inApp(channel) ? [deviceCount(devices, audience)] : []), ...(byEmail(channel) ? [emailCount(emails)] : [])];
  if (audience !== "person") return `Reaches ${parts.join(" · ")}`;
  if (!chosen.length) return "Reaches no one yet";
  if (channel === "app" && !devices) return chosen.length === 1 ? "No device yet. It goes to their chat." : `Reaches ${peopleCount(chosen.length)}, in their chat`;
  return `Reaches ${chosen.length === 1 ? "them" : peopleCount(chosen.length)} · ${parts.join(" · ")}`;
}

/**
 * New announcement (Figma "Web / Team · Announcements"): a title, the message, who it goes to, how
 * (in app, email or both) and Send, which asks once. Choose people adds a picker of everyone's accounts. The action comes bound to the page's database.
 */
export function AnnouncementForm({ reach, people, announce, email }: {
  reach: Reach;
  people: Person[];
  announce: (draft: Draft) => Promise<ActionResult>;
  email: EmailPreview;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("everyone");
  const [picked, setPicked] = useState<string[]>([]);
  const [channel, setChannel] = useState<Channel>("app");
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const chosen = people.filter((person) => picked.includes(person.email));
  const reached = reachOf(audience, channel, reach, chosen);
  const fits = title.trim().length <= TITLE_MAX && body.trim().length <= BODY_MAX;
  const ready = fits && title.trim() && body.trim() && (audience === "person" ? chosen.length > 0 && (inApp(channel) || reached.emails > 0) : reached.devices + reached.emails > 0);
  const target = audience === "person" ? chosenPeople(picked)
    : [...(inApp(channel) ? [deviceCount(reached.devices, audience)] : []), ...(byEmail(channel) ? [emailCount(reached.emails)] : [])].join(" and ");
  const send = () => start(async () => {
    const result = await announce({ title: title.trim(), body: body.trim(), audience, channel, ...(audience === "person" ? { emails: picked } : {}) });
    if (!result.ok) { setError(result.text); return; }
    setAsking(false);
    setTitle(""); setBody(""); setPicked([]);
  });

  return (
    <div className="team-compose">
      <form className="team-card team-announce" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); if (ready) { setError(null); setAsking(true); } }}>
        <input className="team-field" type="text" name="title" placeholder="Title" aria-label="Title" autoComplete="off" aria-invalid={title.trim().length > TITLE_MAX} required value={title} onChange={(event) => setTitle(event.target.value)} />
        <textarea className="team-field" name="message" placeholder="What do you want to tell people?" aria-label="Message" aria-invalid={body.trim().length > BODY_MAX} required value={body} onChange={(event) => setBody(event.target.value)} />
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
        <fieldset className="team-sendTo">
          <legend>Send by</legend>
          <div className="team-switch" role="group" aria-label="Send by">
            {CHANNELS.map((option) => (
              <button key={option} type="button" aria-pressed={channel === option} onClick={() => setChannel(option)}>{CHANNEL_LABEL[option]}</button>
            ))}
          </div>
        </fieldset>
        <div className="team-sendRow">
          <p role="status">{reachLine(audience, channel, reach, chosen)}</p>
          <button type="submit" className={buttonClassName({ variant: "primary" })} disabled={!ready || busy}>Send</button>
        </div>
      </form>
      <Preview draft={{ title: title.trim(), body: body.trim() }} email={email} />
      <Confirm
        open={asking} busy={busy} error={error}
        title={`${channel === "email" ? "Email" : "Send"} “${title.trim()}” to ${target}?`}
        confirm="Send"
        onConfirm={send} onClose={() => setAsking(false)}
      />
    </div>
  );
}
