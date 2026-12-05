import { Skeleton } from "@/app/components/status";
import type { TeamTab } from "@/lib/web/team-paths";

/** Grey blocks in each tab's own layout while it loads, so the page fills in without jumping. */
export function TeamSkeleton({ tab }: { tab: TeamTab }) {
  return (
    <>
      <p className="sr-only" role="status">Loading…</p>
      {BODY[tab]}
    </>
  );
}

const range = (count: number) => Array.from({ length: count }, (_, index) => index);

const Chips = ({ count }: { count: number }) => (
  <div className="team-chips" aria-hidden="true">{range(count).map((index) => <Skeleton key={index} className="team-skelChip" />)}</div>
);

const Counts = ({ count }: { count: number }) => (
  <div className="team-counts" aria-hidden="true">
    {range(count).map((index) => <div key={index} className="team-card team-count"><Skeleton className="team-skelLabel" /><Skeleton className="team-skelValue" /></div>)}
  </div>
);

const Rows = ({ count, icon = false }: { count: number; icon?: boolean }) => (
  <div className="team-card team-rows" aria-hidden="true">
    {range(count).map((index) => (
      <div key={index} className="team-row">
        {icon ? <Skeleton className="team-skelIcon" /> : null}
        <div><Skeleton className="team-skelLine" /><Skeleton className="team-skelCaption" /></div>
        <Skeleton className="team-skelEnd" />
      </div>
    ))}
  </div>
);

const Section = ({ rows, icon }: { rows: number; icon?: boolean }) => (
  <div className="team-section" aria-hidden="true"><Skeleton className="team-skelTitle" /><Rows count={rows} icon={icon} /></div>
);

const Panel = ({ className = "" }: { className?: string }) => (
  <div className={`team-card team-panel ${className}`} aria-hidden="true"><Skeleton className="team-skelTitle" /><Skeleton className="team-skelChart" /></div>
);

const BODY: Record<TeamTab, React.ReactNode> = {
  waitlist: <><Counts count={4} /><Section rows={4} /></>,
  feedback: (
    <div className="team-feedbackBody" data-open="false" aria-hidden="true">
      <div className="team-feedbackList">
        <Chips count={3} />
        {range(4).map((index) => <div key={index} className="team-card team-feedbackItem"><Skeleton className="team-skelCaption" /><Skeleton className="team-skelLine" /><Skeleton className="team-skelCaption" /></div>)}
      </div>
      <div className="team-card team-feedbackDetail team-skelDetail"><Skeleton className="team-skelTitle" /><Skeleton className="team-skelLine" /><Skeleton className="team-skelChart" /></div>
    </div>
  ),
  usage: (
    <>
      <Chips count={4} />
      <Counts count={4} />
      <div className="team-grid" aria-hidden="true"><Panel className="team-wide" /><Panel className="team-narrow" /></div>
      <Panel />
    </>
  ),
  log: <><Chips count={3} /><Section rows={6} icon /></>,
  announcements: (
    <>
      <div className="team-section" aria-hidden="true"><Skeleton className="team-skelTitle" /><div className="team-card team-announce"><Skeleton className="team-skelLine" /><Skeleton className="team-skelChart" /></div></div>
      <Section rows={3} />
    </>
  ),
  settings: <><Section rows={1} /><Section rows={1} /></>,
};
