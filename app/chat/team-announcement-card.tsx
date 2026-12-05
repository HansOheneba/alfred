"use client";

import { useState } from "react";

import { buttonClassName } from "@/app/components/button-styles";

/**
 * An announcement from the team (Figma "Announcement · option B"): a picture band with a sparkle,
 * New, the title, the message and Got it. After Got it the button goes and Alfred asks if there's
 * anything to log.
 */
export function TeamAnnouncementCard({ id, title, text, gotIt, onGotIt }: { id: string; title: string; text: string; gotIt?: boolean; onGotIt: () => void }) {
  const [state, setState] = useState<"open" | "busy" | "failed">("open");
  const answer = async () => {
    setState("busy");
    const response = await fetch("/api/chat/announcement", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId: id }) }).catch(() => null);
    if (!response?.ok) { setState("failed"); return; }
    onGotIt();
  };
  return (
    <section className="alfred-production-chat-announcement" aria-label={title}>
      <div className="alfred-production-chat-announcementPicture" aria-hidden="true"><Sparkle /></div>
      <div className="alfred-production-chat-announcementBody">
        <span className="alfred-production-chat-announcementPill">New</span>
        <h2>{title}</h2>
        <p>{text}</p>
        {gotIt ? null : <button type="button" className={buttonClassName({ variant: "primary", className: "alfred-production-chat-announcementGotIt" })} disabled={state === "busy"} onClick={() => void answer()}>Got it</button>}
        {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That didn’t go through. Try again.</p> : null}
      </div>
    </section>
  );
}

/** Phosphor "sparkle", filled. */
function Sparkle() {
  return (
    <svg viewBox="0 0 256 256" fill="currentColor">
      <path d="M208,144a15.78,15.78,0,0,1-10.42,14.94l-51.65,19-19,51.61a15.92,15.92,0,0,1-29.88,0L78,178l-51.62-19a15.92,15.92,0,0,1,0-29.88l51.65-19,19-51.61a15.92,15.92,0,0,1,29.88,0l19,51.65,51.61,19A15.78,15.78,0,0,1,208,144ZM152,48h16V64a8,8,0,0,0,16,0V48h16a8,8,0,0,0,0-16H184V16a8,8,0,0,0-16,0V32H152a8,8,0,0,0,0,16Zm88,32h-8V72a8,8,0,0,0-16,0v8h-8a8,8,0,0,0,0,16h8v8a8,8,0,0,0,16,0V96h8a8,8,0,0,0,0-16Z" />
    </svg>
  );
}
