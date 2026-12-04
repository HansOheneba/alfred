import Link from "next/link";
import type { ReactNode } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { SOURCE_LABEL, withSource, type DataSource } from "@/lib/backoffice/source";
import type { TeamTheme } from "@/lib/backoffice/theme";
import type { TeamTab } from "@/lib/web/team-paths";
import { TeamRoot } from "./team-root";
import { TeamSkeleton } from "./team-skeleton";
import "./team.css";

export type { TeamTab };

/** Where the page is: the tabs' base path, the database it shows, which databases there are to pick, and the back office theme. */
export type TeamPlace = { base: "/" | "/team/"; source: DataSource; sources: DataSource[]; theme: TeamTheme };

/** A tab's address on this host, keeping the database. */
export const tabHref = (place: TeamPlace, tab: TeamTab, query: Record<string, string | undefined> = {}) =>
  withSource(`${place.base}${tab}`, place.source, query);

/**
 * Filled two-tone tab icons from the design file (Nav/waitlist, Nav/feedback, Nav/usage, Nav/log, Nav/settings).
 * Announcements is Figma's bell-ringing, drawn in the same filled two-tone style as the others.
 */
const TABS: { tab: TeamTab; label: string; short?: string; shape: string; cut: string }[] = [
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
  {
    tab: "announcements",
    label: "Announcements",
    // Six tabs share a phone's bottom bar, where the full word doesn't fit.
    short: "News",
    shape: "M12 2.5C8.96 2.5 6.5 4.96 6.5 8V12.6L4.75 15.5C4.35 16.17 4.83 17 5.6 17H18.4C19.17 17 19.65 16.17 19.25 15.5L17.5 12.6V8C17.5 4.96 15.04 2.5 12 2.5ZM9.2 18.5H14.8C14.45 19.94 13.34 21 12 21C10.66 21 9.55 19.94 9.2 18.5ZM2.3 8.3C2.6 5.9 3.8 3.8 5.6 2.4L6.8 3.9C5.4 5 4.5 6.6 4.2 8.5L2.3 8.3ZM21.7 8.3C21.4 5.9 20.2 3.8 18.4 2.4L17.2 3.9C18.6 5 19.5 6.6 19.8 8.5L21.7 8.3Z",
    cut: "M9.3 8C9.3 6.51 10.51 5.3 12 5.3V6.9C11.39 6.9 10.9 7.39 10.9 8V9.5H9.3V8Z",
  },
  {
    tab: "settings",
    label: "Settings",
    shape: "M10.3 2.3C10.4228 1.94702 10.6525 1.64102 10.9571 1.42449C11.2618 1.20795 11.6263 1.09161 12 1.09161C12.3737 1.09161 12.7382 1.20795 13.0429 1.42449C13.3475 1.64102 13.5772 1.94702 13.7 2.3L14.1 3.5C14.4 4.3 15.3 4.7 16.1 4.4L17.2 3.8C17.5359 3.63958 17.9132 3.58724 18.2801 3.65019C18.647 3.71313 18.9853 3.88827 19.2485 4.15147C19.5117 4.41468 19.6869 4.75301 19.7498 5.11988C19.8128 5.48675 19.7604 5.86411 19.6 6.2L19 7.3C18.6 8.1 19 9 19.9 9.3L21.1 9.7C21.453 9.82284 21.759 10.0525 21.9755 10.3571C22.1921 10.6618 22.3084 11.0263 22.3084 11.4C22.3084 11.7737 22.1921 12.1382 21.9755 12.4429C21.759 12.7475 21.453 12.9772 21.1 13.1L19.9 13.5C19.1 13.8 18.7 14.7 19 15.5L19.6 16.6C19.7604 16.9359 19.8128 17.3132 19.7498 17.6801C19.6869 18.047 19.5117 18.3853 19.2485 18.6485C18.9853 18.9117 18.647 19.0869 18.2801 19.1498C17.9132 19.2128 17.5359 19.1604 17.2 19L16.1 18.4C15.3 18 14.4 18.4 14.1 19.3L13.7 20.5C13.5772 20.853 13.3475 21.159 13.0429 21.3755C12.7382 21.5921 12.3737 21.7084 12 21.7084C11.6263 21.7084 11.2618 21.5921 10.9571 21.3755C10.6525 21.159 10.4228 20.853 10.3 20.5L9.9 19.3C9.6 18.5 8.7 18.1 7.9 18.4L6.8 19C6.46411 19.1604 6.08675 19.2128 5.71988 19.1498C5.35301 19.0869 5.01468 18.9117 4.75147 18.6485C4.48827 18.3853 4.31313 18.047 4.25019 17.6801C4.18724 17.3132 4.23958 16.9359 4.4 16.6L5 15.5C5.4 14.7 5 13.8 4.1 13.5L2.9 13.1C2.54702 12.9772 2.24102 12.7475 2.02449 12.4429C1.80795 12.1382 1.69161 11.7737 1.69161 11.4C1.69161 11.0263 1.80795 10.6618 2.02449 10.3571C2.24102 10.0525 2.54702 9.82284 2.9 9.7L4.1 9.3C4.9 9 5.3 8.1 5 7.3L4.4 6.2C4.23958 5.86411 4.18724 5.48675 4.25019 5.11988C4.31313 4.75301 4.48827 4.41468 4.75147 4.15147C5.01468 3.88827 5.35301 3.71313 5.71988 3.65019C6.08675 3.58724 6.46411 3.63958 6.8 3.8L7.9 4.4C8.7 4.8 9.6 4.4 9.9 3.5L10.3 2.3Z",
    cut: "M12 15.4C13.8778 15.4 15.4 13.8778 15.4 12C15.4 10.1222 13.8778 8.6 12 8.6C10.1222 8.6 8.6 10.1222 8.6 12C8.6 13.8778 10.1222 15.4 12 15.4Z",
  },
];

function TabIcon({ item }: { item: (typeof TABS)[number] }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={item.shape} fill="currentColor" />
      <path d={item.cut} className="team-tabCut" />
    </svg>
  );
}

/** The tabs, as the top pill on a computer or the bottom bar on a phone. While a tab loads there is no place yet, so they show without links. */
function Tabs({ current, place, className, label, short = false }: { current: TeamTab; place?: TeamPlace; className: string; label: string; short?: boolean }) {
  return (
    <nav className={className} aria-label={label}>
      {TABS.map((item) => {
        const name = short && item.short ? item.short : item.label;
        const inner = <><span className="team-tabIcon"><TabIcon item={item} /></span><span>{name}</span></>;
        const currentPage = current === item.tab ? "page" : undefined;
        return place
          ? <Link key={item.tab} href={tabHref(place, item.tab)} aria-current={currentPage}>{inner}</Link>
          : <a key={item.tab} aria-current={currentPage} aria-disabled="true">{inner}</a>;
      })}
    </nav>
  );
}

/**
 * The team's own frame. On a computer: Alfred with a Team badge, the six tabs in a centred pill,
 * and Live / Staging on the right when staging is set up. On a phone: a small Live / Staging pill at
 * the top (with `lead` beside it: a back button or a picker) and the tabs in a bar at the bottom,
 * which a page that opens on its own screen (`alone`) leaves out.
 */
export function TeamShell({ current, place, lead, alone = false, children }: {
  current: TeamTab;
  place?: TeamPlace;
  lead?: ReactNode;
  alone?: boolean;
  children: ReactNode;
}) {
  const brand = (
    <>
      <AlfredAvatar sizeClass="team-brandMark" sizes="36px" loading="eager" />
      <span>Alfred</span>
      <span className="team-badge team-badge--accent">Team</span>
    </>
  );
  return (
    <TeamRoot theme={place?.theme}>
      <header className={`team-top${lead ? " team-top--lead" : ""}`}>
        {place ? <Link href={tabHref(place, "waitlist")} className="team-brand">{brand}</Link> : <span className="team-brand">{brand}</span>}
        <Tabs current={current} place={place} className="team-tabs" label="Team" />
        {lead ? <div className="team-lead">{lead}</div> : null}
        {place && place.sources.length > 1 ? (
          <nav className="team-switch team-source" aria-label="Database">
            {place.sources.map((source) => (
              <Link key={source} href={withSource(`${place.base}${current}`, source)} aria-current={source === place.source ? "true" : undefined}>
                {SOURCE_LABEL[source]}
              </Link>
            ))}
          </nav>
        ) : <span className="team-source" aria-hidden="true" />}
      </header>
      <main className={`team-main team-main--${current}${alone ? " team-main--alone" : ""}`}>{children}</main>
      {alone ? null : <Tabs current={current} place={place} className="team-tabBar" label="Team tabs" short />}
    </TeamRoot>
  );
}

/** A tab's skeleton while it loads, in the frame so the page doesn't jump. */
export function TeamLoading({ current }: { current: TeamTab }) {
  return <TeamShell current={current}><TeamSkeleton tab={current} /></TeamShell>;
}
