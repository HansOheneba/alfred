import Link from "next/link";

import { buttonClassName } from "@/app/components/button-styles";
import { SHOW_ME_HREF, type ShowMePage } from "@/lib/backoffice/audience";

/** An announcement from the team (Figma "Row · alfred · announcement"): New, its title, the message, and Show me when the team picked a page. */
export function TeamAnnouncementCard({ title, text, showMe }: { title: string; text: string; showMe?: ShowMePage }) {
  return (
    <section className="alfred-production-chat-announcement" aria-label={title}>
      <span className="alfred-production-chat-announcementPill">New</span>
      <h2>{title}</h2>
      <p>{text}</p>
      {showMe ? <Link className={buttonClassName({ variant: "primary", className: "alfred-production-chat-announcementShow" })} href={SHOW_ME_HREF[showMe]}>Show me</Link> : null}
    </section>
  );
}
