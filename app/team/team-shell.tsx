import Link from "next/link";
import type { ReactNode } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { SOURCE_LABEL, withSource, type DataSource } from "@/lib/backoffice/source";
import type { TeamTab } from "@/lib/web/team-paths";
import "./team.css";

export type { TeamTab };

/** Where the page is: the tabs' base path, the database it shows, and which databases there are to pick. */
export type TeamPlace = { base: "/" | "/team/"; source: DataSource; sources: DataSource[] };

/** A tab's address on this host, keeping the database. */
export const tabHref = (place: TeamPlace, tab: TeamTab, query: Record<string, string | undefined> = {}) =>
  withSource(`${place.base}${tab}`, place.source, query);

/** Filled two-tone tab icons from the design file (Nav/waitlist, Nav/feedback, Nav/usage, Nav/log). */
const TABS: { tab: TeamTab; label: string; shape: string; cut: string }[] = [
  {
    tab: "waitlist",
    label: "Waitlist",
    shape: "M9 11C10.0609 11 11.0783 10.5786 11.8284 9.82843C12.5786 9.07828 13 8.06087 13 7C13 5.93913 12.5786 4.92172 11.8284 4.17157C11.0783 3.42143 10.0609 3 9 3C7.93913 3 6.92172 3.42143 6.17157 4.17157C5.42143 4.92172 5 5.93913 5 7C5 8.06087 5.42143 9.07828 6.17157 9.82843C6.92172 10.5786 7.93913 11 9 11ZM2 20C2 16.4 5.1 13.5 9 13.5C12.9 13.5 16 16.4 16 20V21H2V20ZM17 11C17.7956 11 18.5587 10.6839 19.1213 10.1213C19.6839 9.55871 20 8.79565 20 8C20 7.20435 19.6839 6.44129 19.1213 5.87868C18.5587 5.31607 17.7956 5 17 5C16.2044 5 15.4413 5.31607 14.8787 5.87868C14.3161 6.44129 14 7.20435 14 8C14 8.79565 14.3161 9.55871 14.8787 10.1213C15.4413 10.6839 16.2044 11 17 11ZM17.6 13.6C20.2 14 22 16 22 18.5V21H17.5V20C17.5 17.6 16.6 15.4 15.1 14C15.9 13.7 16.7 13.6 17.6 13.6Z",
    cut: "M6.5 17.2H11.5V18.8H6.5V17.2Z",
  },
  {
    tab: "feedback",
    label: "Feedback",
    shape: "M5 3H19C19.7956 3 20.5587 3.31607 21.1213 3.87868C21.6839 4.44129 22 5.20435 22 6V15C22 15.7956 21.6839 16.5587 21.1213 17.1213C20.5587 17.6839 19.7956 18 19 18H10.5L5.6 21.6C5 22 4 21.6 4 20.8V18C3.41965 17.7948 2.91645 17.4161 2.55866 16.9152C2.20088 16.4143 2.00584 15.8155 2 15.2V6C2 5.20435 2.31607 4.44129 2.87868 3.87868C3.44129 3.31607 4.20435 3 5 3Z",
    cut: "M7 7.8H17V9.6H7V7.8ZM7 11.6H13.5V13.4H7V11.6Z",
  },
  {
    tab: "usage",
    label: "Usage",
    shape: "M5 2H19C19.7956 2 20.5587 2.31607 21.1213 2.87868C21.6839 3.44129 22 4.20435 22 5V19C22 19.7956 21.6839 20.5587 21.1213 21.1213C20.5587 21.6839 19.7956 22 19 22H5C4.20435 22 3.44129 21.6839 2.87868 21.1213C2.31607 20.5587 2 19.7956 2 19V5C2 4.20435 2.31607 3.44129 2.87868 2.87868C3.44129 2.31607 4.20435 2 5 2Z",
    cut: "M6.5 13H9.1V18H6.5V13ZM10.7 9H13.3V18H10.7V9ZM14.9 6H17.5V18H14.9V6Z",
  },
  {
    tab: "log",
    label: "Log",
    shape: "M6 2H18C18.7956 2 19.5587 2.31607 20.1213 2.87868C20.6839 3.44129 21 4.20435 21 5V19C21 19.7956 20.6839 20.5587 20.1213 21.1213C19.5587 21.6839 18.7956 22 18 22H6C5.20435 22 4.44129 21.6839 3.87868 21.1213C3.31607 20.5587 3 19.7956 3 19V5C3 4.20435 3.31607 3.44129 3.87868 2.87868C4.44129 2.31607 5.20435 2 6 2Z",
    cut: "M7 7H8.8V8.8H7V7ZM10.5 7H17V8.8H10.5V7ZM7 11.1H8.8V12.9H7V11.1ZM10.5 11.1H17V12.9H10.5V11.1ZM7 15.2H8.8V17H7V15.2ZM10.5 15.2H15V17H10.5V15.2Z",
  },
];

/**
 * The team's own frame: Alfred with a Team badge on the left, the four tabs in a centred pill,
 * and Live / Staging on the right when staging is set up. While a tab loads there is no place
 * yet, so the tabs show without links.
 */
export function TeamShell({ current, place, children }: { current: TeamTab; place?: TeamPlace; children: ReactNode }) {
  const brand = (
    <>
      <AlfredAvatar sizeClass="team-brandMark" sizes="36px" loading="eager" />
      <span>Alfred</span>
      <span className="team-badge team-badge--accent">Team</span>
    </>
  );
  return (
    <div className="team">
      <header className="team-top">
        {place ? <Link href={tabHref(place, "waitlist")} className="team-brand">{brand}</Link> : <span className="team-brand">{brand}</span>}
        <nav className="team-tabs" aria-label="Team">
          {TABS.map((item) => {
            const inner = (
              <>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={item.shape} fill="currentColor" />
                  <path d={item.cut} className="team-tabCut" />
                </svg>
                <span>{item.label}</span>
              </>
            );
            const currentPage = current === item.tab ? "page" : undefined;
            return place
              ? <Link key={item.tab} href={tabHref(place, item.tab)} aria-current={currentPage}>{inner}</Link>
              : <a key={item.tab} aria-current={currentPage} aria-disabled="true">{inner}</a>;
          })}
        </nav>
        {place && place.sources.length > 1 ? (
          <nav className="team-switch team-source" aria-label="Database">
            {place.sources.map((source) => (
              <Link key={source} href={withSource(`${place.base}${current}`, source)} aria-current={source === place.source ? "true" : undefined}>
                {SOURCE_LABEL[source]}
              </Link>
            ))}
          </nav>
        ) : <span aria-hidden="true" />}
      </header>
      <main className={`team-main team-main--${current}`}>{children}</main>
    </div>
  );
}

/** A thin status line for while a tab loads, in the frame so the page doesn't jump. */
export function TeamLoading({ current }: { current: TeamTab }) {
  return <TeamShell current={current}><p className="team-loading" role="status">Loading…</p></TeamShell>;
}
