/** An announcement from the team (Figma "Row · alfred · announcement"): New, its title, then the message. */
export function TeamAnnouncementCard({ title, text }: { title: string; text: string }) {
  return (
    <section className="alfred-production-chat-announcement" aria-label={title}>
      <span className="alfred-production-chat-announcementPill">New</span>
      <h2>{title}</h2>
      <p>{text}</p>
    </section>
  );
}
