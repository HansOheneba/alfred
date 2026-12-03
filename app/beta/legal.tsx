import type { ReactNode } from "react";

import { Logo } from "./parts";
import "./beta.css";

/** Who runs Alfred and where to reach them, shown on the Privacy and Terms pages. */
export const OPERATOR = "DesignTech";
export const CONTACT_EMAIL = "designtechie.co@gmail.com";

/**
 * The Terms and Privacy version new accounts agree to: the day the pages last
 * changed. Change it with the pages, and in a migration's handle_new_user, so
 * new profiles record the version they saw (tests/terms-acceptance.test.ts checks).
 */
export const LEGAL_VERSION = "2026-12-03";

/** "2 December 2026", for the pages' "Last updated" line. */
export const LEGAL_UPDATED = new Date(`${LEGAL_VERSION}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

export type LegalSection = { title: string; body: ReactNode };

/** A plain reading page in the beta site's look: logo, title, sections, the same footer. */
export function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro: ReactNode; sections: LegalSection[] }) {
  return (
    <div className="beta">
      <header className="beta-nav beta-wrap">
        <a href="/beta" aria-label="Alfred home"><Logo /></a>
        <a className="beta-button" href="/beta#join">Join the beta</a>
      </header>

      <main className="beta-legal beta-wrap">
        <article>
          <h1 className="beta-h2">{title}</h1>
          <p className="beta-legal-updated">Last updated {updated}</p>
          <div className="beta-legal-intro">{intro}</div>
          {sections.map((section) => (
            <section key={section.title}>
              <h2>{section.title}</h2>
              {section.body}
            </section>
          ))}
        </article>
      </main>

      <footer className="beta-footer beta-wrap">
        <div className="beta-bottom">
          <p className="beta-bottom-brand"><Logo /><span>© 2026 Alfred</span></p>
          <nav className="beta-bottom-links" aria-label="Legal">
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
