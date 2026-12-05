"use client";

import { useState } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { UpdateIcon } from "@/app/components/update-icon";
import type { Update } from "@/lib/whats-new";
import "./team-announcement-card.css";

/**
 * A post from the team (Figma "Announcement · option B", "Changelog · chat card"): a picture band
 * with a sparkle, New, the title, then the message or, for a What's new, its updates, and Got it.
 * After Got it the button goes and Alfred asks if there's anything to log.
 */
export function TeamAnnouncementCard({ id, title, text, updates, gotIt, onGotIt }: { id: string; title: string; text: string; updates?: Update[]; gotIt?: boolean; onGotIt: () => void }) {
  const [state, setState] = useState<"open" | "busy" | "failed">("open");
  const answer = async () => {
    setState("busy");
    const response = await fetch("/api/chat/announcement", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId: id }) }).catch(() => null);
    if (!response?.ok) { setState("failed"); return; }
    onGotIt();
  };
  return (
    <section className="alfred-production-chat-announcement" aria-label={title}>
      <div className="alfred-production-chat-announcementPicture" aria-hidden="true"><UpdateIcon name="sparkle" /></div>
      <div className="alfred-production-chat-announcementBody">
        <span className="alfred-production-chat-announcementPill">New</span>
        <h2>{title}</h2>
        {updates?.length ? (
          <>
            <p>{updates.length === 1 ? "1 update" : `${updates.length} updates`}</p>
            <ul className="alfred-production-chat-announcementUpdates">
              {updates.map((update, index) => (
                <li key={index}>
                  <span className="alfred-production-chat-announcementIcon"><UpdateIcon name={update.icon} /></span>
                  <span><strong>{update.heading}</strong>{update.line ? <span>{update.line}</span> : null}</span>
                </li>
              ))}
            </ul>
          </>
        ) : <p>{text}</p>}
        {gotIt ? null : <button type="button" className={buttonClassName({ variant: "primary", className: "alfred-production-chat-announcementGotIt" })} disabled={state === "busy"} onClick={() => void answer()}>Got it</button>}
        {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That didn’t go through. Try again.</p> : null}
      </div>
    </section>
  );
}
