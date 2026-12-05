"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { UpdateIcon } from "@/app/components/update-icon";
import { byEmail, CHANNEL_LABEL, CHANNELS, deviceCount, emailCount, inApp, TITLE_MAX, type Channel, type Reach } from "@/lib/backoffice/audience";
import { HEADING_MAX, LINE_MAX, UPDATE_ICON_LABEL, UPDATE_ICONS, UPDATES_MAX, updatesText, WHATS_NEW_TITLE, type Update, type UpdateIcon as IconName } from "@/lib/whats-new";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";
import { Preview, type EmailPreview } from "./preview";

type Post = { title: string; updates: Update[]; channel: Channel };

const blank = (): Update => ({ icon: "sparkle", heading: "", line: "" });

/** "Reaches everyone · 37 devices · 37 emails": a What's new always goes to everyone. */
export function whatsNewReach(channel: Channel, reach: Reach): string {
  return ["Reaches everyone", ...(inApp(channel) ? [deviceCount(reach.devices.everyone)] : []), ...(byEmail(channel) ? [emailCount(reach.emails.everyone)] : [])].join(" · ");
}

/**
 * New What's new (Figma "Web / Team · Announcements · What's new"): a title, then the updates, each
 * an icon from the picker, a heading and one line, Add update, how it goes out, and Send, which
 * asks once.
 */
export function WhatsNewForm({ reach, post, email }: { reach: Reach; post: (value: Post) => Promise<ActionResult>; email: EmailPreview }) {
  const [title, setTitle] = useState(WHATS_NEW_TITLE);
  const [updates, setUpdates] = useState<Update[]>([blank()]);
  const [channel, setChannel] = useState<Channel>("app");
  const [picking, setPicking] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const change = (index: number, patch: Partial<Update>) => setUpdates((all) => all.map((update, at) => (at === index ? { ...update, ...patch } : update)));
  const written = updates.filter((update) => update.heading.trim());
  const fits = title.trim().length <= TITLE_MAX && updates.every((update) => update.heading.trim().length <= HEADING_MAX && update.line.trim().length <= LINE_MAX);
  const ready = fits && title.trim() && written.length > 0 && (inApp(channel) ? reach.devices.everyone : 0) + (byEmail(channel) ? reach.emails.everyone : 0) > 0;
  const shown = written.map((update) => ({ icon: update.icon, heading: update.heading.trim(), line: update.line.trim() }));
  const send = () => start(async () => {
    const result = await post({ title: title.trim(), channel, updates: shown });
    if (!result.ok) { setError(result.text); return; }
    setAsking(false);
    setTitle(WHATS_NEW_TITLE); setUpdates([blank()]);
  });

  return (
    <div className="team-compose">
      <form className="team-card team-announce" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); if (ready) { setError(null); setAsking(true); } }}>
        <input className="team-field" type="text" name="title" placeholder="Title" aria-label="Title" autoComplete="off" aria-invalid={title.trim().length > TITLE_MAX} required value={title} onChange={(event) => setTitle(event.target.value)} />
        <fieldset className="team-sendTo team-updates">
          <legend>Updates</legend>
          <ul>
            {updates.map((update, index) => (
              <li key={index} className="team-update">
                <div className="team-updatePick">
                  <button type="button" className="team-updateIcon" aria-label={`Icon: ${UPDATE_ICON_LABEL[update.icon]}`} aria-expanded={picking === index} onClick={() => setPicking(picking === index ? null : index)}>
                    <UpdateIcon name={update.icon} />
                  </button>
                  {picking === index ? <IconPicker chosen={update.icon} onPick={(icon) => { change(index, { icon }); setPicking(null); }} onClose={() => setPicking(null)} /> : null}
                </div>
                <input className="team-field team-updateHeading" type="text" placeholder="Heading" aria-label="Heading" autoComplete="off" aria-invalid={update.heading.trim().length > HEADING_MAX} value={update.heading} onChange={(event) => change(index, { heading: event.target.value })} />
                <textarea className="team-field team-updateLine" rows={1} placeholder="One line about it" aria-label="One line about it" aria-invalid={update.line.trim().length > LINE_MAX} value={update.line} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} onChange={(event) => change(index, { line: event.target.value.replace(/\s*\n\s*/g, " ") })} />
                <button type="button" className="team-updateRemove" aria-label="Remove update" disabled={updates.length === 1} onClick={() => setUpdates((all) => all.filter((_, at) => at !== index))}>
                  <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z" /></svg>
                </button>
              </li>
            ))}
          </ul>
          {updates.length < UPDATES_MAX ? (
            <button type="button" className="team-addUpdate" onClick={() => setUpdates((all) => [...all, blank()])}>
              <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z" /></svg>
              Add update
            </button>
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
          <p role="status">{whatsNewReach(channel, reach)}</p>
          <button type="submit" className={buttonClassName({ variant: "primary" })} disabled={!ready || busy}>Send</button>
        </div>
      </form>
      <Preview draft={{ title: title.trim(), body: updatesText(shown), updates: shown }} email={email} />
      <Confirm
        open={asking} busy={busy} error={error}
        title={`${channel === "email" ? "Email" : "Send"} “${title.trim()}” to everyone?`}
        confirm="Send"
        onConfirm={send} onClose={() => setAsking(false)}
      />
    </div>
  );
}

/** The twelve icons in a small grid under the row's icon; the chosen one is ringed. Escape or a click outside closes it. */
function IconPicker({ chosen, onPick, onClose }: { chosen: IconName; onPick: (icon: IconName) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!ref.current?.parentElement?.contains(event.target as Node)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    ref.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", escape); };
  }, [onClose]);
  return (
    <div ref={ref} className="team-iconPicker" role="group" aria-label="Pick an icon">
      {UPDATE_ICONS.map((icon) => (
        <button key={icon} type="button" className="team-updateIcon" aria-label={UPDATE_ICON_LABEL[icon]} aria-pressed={icon === chosen} onClick={() => onPick(icon)}>
          <UpdateIcon name={icon} />
        </button>
      ))}
    </div>
  );
}
