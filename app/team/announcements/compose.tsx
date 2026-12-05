"use client";

import { useState, type ComponentProps } from "react";

import { AnnouncementForm } from "./announcement-form";
import type { EmailPreview } from "./preview";
import { WhatsNewForm } from "./whats-new-form";

const KINDS = [["announcement", "Announcement"], ["whats_new", "What’s new"]] as const;

/** The top of the Announcements page: Announcement or What's new, and the form for the one chosen. */
export function Compose({ reach, people, announce, post, email }: Pick<ComponentProps<typeof AnnouncementForm>, "reach" | "people" | "announce"> & Pick<ComponentProps<typeof WhatsNewForm>, "post"> & { email: EmailPreview }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("announcement");
  return (
    <section className="team-section" aria-label={kind === "announcement" ? "New announcement" : "New What’s new"}>
      <div className="team-switch team-kind" role="group" aria-label="Kind">
        {KINDS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>
        ))}
      </div>
      {kind === "announcement" ? <AnnouncementForm reach={reach} people={people} announce={announce} email={email} /> : <WhatsNewForm reach={reach} post={post} email={email} />}
    </section>
  );
}
