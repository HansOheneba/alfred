import type { ReactNode } from "react";

import { Logo } from "./parts";
import "./beta.css";

export const OPERATOR_BRAND = "DesignTech";
export const OPERATOR = `Hans Opoku, trading as ${OPERATOR_BRAND}`;
export const CONTACT_EMAIL = "designtechie.co@gmail.com";

export const LEGAL_VERSION = "2027-01-01";

export const LEGAL_UPDATED = new Date(`${LEGAL_VERSION}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

export type LegalSection = { title: string; body: ReactNode };

export function LegalPage({ title, updated, intro, sections }: { title: string; updated?: string; intro: ReactNode; sections: LegalSection[] }) {
  return (
    <div className="beta">
      <header className="beta-nav beta-wrap">
        <a href="/beta" aria-label="Alfred home"><Logo /></a>
        <a className="beta-button" href="/beta#join">Get Alfred</a>
      </header>

      <main className="beta-legal beta-wrap">
        <article>
          <h1 className="beta-h2">{title}</h1>
          {updated ? <p className="beta-legal-updated">Last updated {updated}</p> : null}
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
          <p className="beta-bottom-brand"><Logo /><span>© 2027 Alfred</span></p>
          <nav className="beta-bottom-links" aria-label="Legal">
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/support">Support</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
