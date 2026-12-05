import type { FeedbackStatus } from "@/lib/backoffice/feedback";

/** Filled icons for an empty list: an inbox for New, an eye for Seen, a tick for Fixed. */
const EMPTY: Record<FeedbackStatus, { text: string; icon: string }> = {
  new: { text: "No new feedback", icon: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 10v6h14v-6h-4a3 3 0 0 1-6 0H5Z" },
  seen: { text: "Nothing waiting on a fix", icon: "M12 5c5 0 8.6 3.6 10 7-1.4 3.4-5 7-10 7S3.4 15.4 2 12c1.4-3.4 5-7 10-7Zm0 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" },
  done: { text: "Nothing fixed yet", icon: "M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm4.3 6.3-5.6 5.6-2.9-2.9-1.4 1.4 4.3 4.3 7-7-1.4-1.4Z" },
};

export function FeedbackEmpty({ status }: { status: FeedbackStatus }) {
  const empty = EMPTY[status];
  return (
    <div className="team-card team-empty">
      <span className="team-emptyIcon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={empty.icon} fill="currentColor" fillRule="evenodd" /></svg></span>
      <p>{empty.text}</p>
    </div>
  );
}
