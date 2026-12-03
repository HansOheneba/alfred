import Link from "next/link";

import { Logo, SiteIcon } from "@/app/beta/parts";
import { WAITLIST_EMAIL_ERROR } from "@/lib/waitlist/join";
import "@/app/beta/beta.css";

/** What a join says when the form posted itself, before the page's code was running. */
export const PROBLEMS: Record<string, string> = {
  email: WAITLIST_EMAIL_ERROR,
  busy: "Too many tries. Wait a few minutes, then try again.",
  failed: "That didn’t go through. Try again in a minute.",
};

/** The beta site's frame around one answer. Plain HTML, so it shows even when no script runs. */
export function JoinAnswer({ problem }: { problem: string | null }) {
  const text = problem ? PROBLEMS[problem] ?? PROBLEMS.failed : null;
  return (
    <div className="beta">
      <header className="beta-nav beta-wrap">
        <Link href="/" aria-label="Alfred home"><Logo /></Link>
      </header>
      <main className="beta-legal beta-wrap">
        {text ? (
          <div className="beta-joined">
            <p className="beta-form-error" role="alert"><SiteIcon name="info" size={16} />{text}</p>
            <Link className="beta-button" href="/#join">Try again</Link>
          </div>
        ) : (
          // New or already waiting, it says the same, so it can't be used to check who is on the list.
          <div className="beta-joined">
            <div className="beta-done is-joined" role="status">
              <span className="beta-done-icon" aria-hidden="true">
                <svg viewBox="0 0 256 256" fill="currentColor"><path d="M205.66,85.66l-96,96a8,8,0,0,1-11.32,0l-40-40a8,8,0,0,1,11.32-11.32L104,164.69l90.34-90.35a8,8,0,0,1,11.32,11.32Z" /></svg>
              </span>
              <span className="beta-done-text">
                <strong>You’re on the list</strong>
                <span>We’ll email you when your invite is ready.</span>
              </span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
