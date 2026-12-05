"use client";

import { useEffect, useState } from "react";

import { TeamAnnouncementCard } from "@/app/chat/team-announcement-card";
import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { updatesHeadline, type Update } from "@/lib/whats-new";

export type PreviewDraft = { title: string; body: string; updates?: Update[] };
export type EmailPreview = (draft: PreviewDraft) => Promise<{ ok: true; html: string } | { ok: false }>;

const TABS = [["chat", "Chat"], ["email", "Email"], ["notification", "Notification"]] as const;
type Tab = (typeof TABS)[number][0];

/** What the phone notification says: the title, then the message or, for a What's new, its headings. */
export function notificationText(draft: PreviewDraft): string {
  return draft.updates?.length ? updatesHeadline(draft.updates) : draft.body;
}

/**
 * Preview (Figma "Web / Team · Announcements · What's new · Preview"): what people will get, as it's
 * typed. Chat shows the card itself, Email the email as drawn for sending, Notification the phone's
 * banner. Nothing in it can be pressed.
 */
export function Preview({ draft, email }: { draft: PreviewDraft; email: EmailPreview }) {
  const [tab, setTab] = useState<Tab>("chat");
  return (
    <aside className="team-card team-preview" aria-label="Preview">
      <div className="team-previewHead">
        <h2>Preview</h2>
        <div className="team-switch team-previewTabs" role="group" aria-label="Preview of">
          {TABS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="team-previewStage" inert>
        {tab === "chat" ? (
          <div className="team-previewChat">
            <AlfredAvatar sizeClass="team-previewAvatar" sizes="28px" />
            <TeamAnnouncementCard id="preview" title={draft.title} text={draft.body} updates={draft.updates} onGotIt={() => {}} />
          </div>
        ) : tab === "email" ? <EmailFrame draft={draft} email={email} /> : (
          <div className="team-previewNote">
            <AlfredAvatar sizeClass="team-previewNoteIcon" sizes="32px" />
            <div>
              <p><strong>{draft.title}</strong><small>now</small></p>
              <p>{notificationText(draft)}</p>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

/** The email, drawn on the server a moment after typing stops, in a frame that runs no scripts. */
function EmailFrame({ draft, email }: { draft: PreviewDraft; email: EmailPreview }) {
  const [html, setHtml] = useState<string | null>(null);
  const key = JSON.stringify(draft);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void email(JSON.parse(key) as PreviewDraft).catch(() => ({ ok: false as const })).then((result) => { if (live && result.ok) setHtml(result.html); });
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [key, email]);
  return html === null ? <div className="team-previewEmail" aria-busy="true" /> : <iframe className="team-previewEmail" title="Email preview" sandbox="allow-same-origin" srcDoc={html} />;
}
