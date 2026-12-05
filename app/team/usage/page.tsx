import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { listWhen, shortDay } from "@/lib/backoffice/dates";
import type { ModelPurpose } from "@/lib/backoffice/model-use";
import { loadUsage, parseUsageRange, RANGE_LABEL, USAGE_RANGES, type Bar, type EveryoneScope, type PersonScope, type UsageRange, type UsageReport } from "@/lib/backoffice/usage";
import { deleteAccount, setMonthlyLimit, suspendAccount, unsuspendAccount } from "../actions";
import { teamOnly } from "../gate";
import { databaseOf, teamPlace } from "../place";
import { tabHref, TeamLoading, TeamShell, type TeamPlace } from "../team-shell";
import { LimitControl } from "./limit-control";
import { PersonAccount } from "./person-actions";
import { PersonPicker } from "./person-picker";

type Props = { searchParams: Promise<{ range?: string; person?: string; source?: string }> };

export default function UsagePage({ searchParams }: Props) {
  return <Suspense fallback={<TeamLoading current="usage" />}><Usage searchParams={searchParams} /></Suspense>;
}

const count = (value: number) => value.toLocaleString("en-GB");
const percent = (share: number) => `${Math.round(share * 100)}%`;
const dollars = (usd: number) => `$${usd.toFixed(2)}`;
const PURPOSE: Record<ModelPurpose, string> = { chat: "Chat", bank_text: "Bank texts", screenshot: "Screenshots", voice: "Voice notes" };
const RANGE_CAPTION: Record<UsageRange, string> = { "7d": "Last 7 days", "30d": "Last 30 days", all: "All time" };

async function Usage({ searchParams }: Props) {
  await connection();
  const params = await searchParams;
  const place = await teamPlace(params.source);
  const gate = await teamOnly();
  if ("show" in gate) return gate.show;
  const range = parseUsageRange(params.range);
  const now = new Date();
  const report = await loadUsage(databaseOf(place).settings, range, now, params.person ?? null);
  const { scope } = report;
  const person = scope.kind === "person" ? scope.id : undefined;
  // The person stays in the address, so it survives a reload and a change of range.
  const href = (next: { range?: UsageRange; person?: string | null }) =>
    tabHref(place, "usage", { range: next.range ?? (range === "30d" ? undefined : range), person: next.person === null ? undefined : next.person ?? person });
  const picker = (
    <PersonPicker
      chosen={person ?? ""}
      options={[{ value: "", label: "Everyone", href: href({ person: null }) }, ...report.names.map((name) => ({ value: name.id, label: name.name, href: href({ person: name.id }) }))]}
    />
  );
  return (
    <TeamShell current="usage" place={place} lead={picker}>
      <div className="team-controls">
        <div className="team-controlsPicker">{picker}</div>
        <span className="team-controlsDivider" aria-hidden="true" />
        <nav className="team-chips" aria-label="Range">
          {USAGE_RANGES.map((option) => (
            <Link key={option} href={href({ range: option })} aria-current={option === range ? "true" : undefined}>{RANGE_LABEL[option]}</Link>
          ))}
        </nav>
      </div>
      {scope.kind === "everyone"
        ? <Everyone report={report} scope={scope} place={place} now={now} />
        : <Person report={report} scope={scope} now={now} account={scope.email ? (
          <PersonAccount
            email={scope.email} suspended={scope.suspended} everyoneHref={href({ person: null })}
            suspend={suspendAccount.bind(null, place.source, scope.email)}
            unsuspend={unsuspendAccount.bind(null, place.source, scope.email)}
            remove={deleteAccount.bind(null, place.source, scope.email)}
          />
        ) : null} />}
    </TeamShell>
  );
}

function Everyone({ report, scope, place, now }: { report: UsageReport; scope: EveryoneScope; place: TeamPlace; now: Date }) {
  const firstFunnel = Math.max(1, scope.funnel[0]?.count ?? 0);
  return (
    <>
      <div className="team-counts">
        <Tile label="People" value={count(scope.tiles.people)} />
        <Tile label="Active this week" value={count(scope.tiles.activeThisWeek)} />
        <Tile label="Messages" value={count(scope.tiles.messages)} />
        <Tile label="Things logged" value={count(scope.tiles.logged)} />
      </div>
      <div className="team-grid">
        <MessagesPanel report={report} className="team-wide" />
        <section className="team-card team-panel team-narrow" aria-label="New people per week">
          <div className="team-panelHead"><h2 className="team-title">New people per week</h2></div>
          <Bars bars={scope.newPeoplePerWeek} />
          <Axis bars={scope.newPeoplePerWeek} weekly />
        </section>
      </div>
      <section className="team-card team-panel" aria-label="Getting started">
        <h2 className="team-title">Getting started</h2>
        {scope.funnel.map((step) => (
          <div key={step.label} className="team-funnel">
            <span>{step.label}</span>
            <Track share={step.count / firstFunnel} />
            <span>{count(step.count)}</span>
          </div>
        ))}
      </section>
      <div className="team-grid">
        <ReadingsPanel report={report} />
        <WentWrongPanel report={report} withCredit />
      </div>
      <div className="team-grid">
        <section className="team-card team-table" aria-label="People">
          <h2 className="team-title team-tableTitle">People</h2>
          <table>
            <thead><tr><th scope="col">Person</th><th scope="col">Joined</th><th scope="col">Last active</th><th scope="col">Messages</th><th scope="col">Things logged</th><th scope="col">Model cost</th></tr></thead>
            <tbody>
              {scope.people.map((person) => (
                <tr key={person.id}>
                  <td>
                    <span>{person.name}</span>
                    <span className="team-caption team-personLine">
                      {`${count(person.messages)} messages · ${count(person.logged)} logged · ${person.lastActive ? `active ${lastActive(person.lastActive, now).toLowerCase()}` : "not active yet"}`}
                    </span>
                  </td>
                  <td>{shortDay(person.joined)}</td>
                  <td>{person.lastActive ? lastActive(person.lastActive, now) : "Not yet"}</td>
                  <td>{count(person.messages)}</td>
                  <td>{count(person.logged)}</td>
                  <td>{dollars(person.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <RepliesPanel report={report} className="team-narrow" />
      </div>
      <ModelPanel report={report} limit={
        <div className="team-limit">
          <LimitControl spent={dollars(scope.spentThisMonth)} limit={scope.limit} save={setMonthlyLimit.bind(null, place.source)} />
          <Track share={scope.limit > 0 ? scope.spentThisMonth / scope.limit : 1} tone={scope.spentThisMonth > scope.limit ? "is-bad" : undefined} />
        </div>
      } />
    </>
  );
}

/** One person, as Figma "Usage · One person": their tiles and dates, no people table and no monthly limit. */
function Person({ report, scope, now, account }: { report: UsageReport; scope: PersonScope; now: Date; account: React.ReactNode }) {
  return (
    <>
      {account}
      <div className="team-counts">
        <Tile label="Joined" value={shortDay(scope.joined)} />
        <Tile label="Last active" value={scope.lastActive ? lastActive(scope.lastActive, now) : "Not yet"} />
        <Tile label="Messages" value={count(scope.messages)} />
        <Tile label="Things logged" value={count(scope.logged)} />
      </div>
      <MessagesPanel report={report} />
      <section className="team-card team-panel" aria-label="Getting started">
        <h2 className="team-title">Getting started</h2>
        {scope.steps.map((step) => (
          <div key={step.label} className="team-funnel">
            <span>{step.label}</span>
            <Track share={step.at ? 1 : 0} />
            <span>{step.at ? shortDay(step.at) : "Not yet"}</span>
          </div>
        ))}
      </section>
      <div className="team-grid">
        <ReadingsPanel report={report} />
        <WentWrongPanel report={report} withCredit={false} />
      </div>
      <RepliesPanel report={report} />
      <ModelPanel report={report} />
    </>
  );
}

function MessagesPanel({ report, className = "" }: { report: UsageReport; className?: string }) {
  const weekly = report.range === "all";
  const title = weekly ? "Messages per week" : "Messages per day";
  return (
    <section className={`team-card team-panel ${className}`} aria-label={title}>
      <div className="team-panelHead"><h2 className="team-title">{title}</h2><Key first="Web" second="Telegram" /></div>
      <Bars bars={report.messagesPerDay} />
      <Axis bars={report.messagesPerDay} weekly={weekly} />
    </section>
  );
}

function ReadingsPanel({ report }: { report: UsageReport }) {
  const readings = report.readings ?? { accepted: 0, changed: 0, undone: 0 };
  return (
    <section className="team-card team-panel team-half" aria-label="Alfred's readings">
      <h2 className="team-title">Alfred’s readings</h2>
      <Share label="Accepted as read" share={readings.accepted} tone="is-good" />
      <Share label="Changed by the person" share={readings.changed} />
      <Share label="Undone" share={readings.undone} tone="is-bad" />
    </section>
  );
}

function WentWrongPanel({ report, withCredit }: { report: UsageReport; withCredit: boolean }) {
  const wrong = report.wentWrong;
  return (
    <section className="team-card team-panel team-half" aria-label="What went wrong">
      <div className="team-panelHead"><h2 className="team-title">What went wrong</h2><span className="team-caption">{RANGE_CAPTION[report.range]}</span></div>
      <Line label="Claude took too long" value={count(wrong.tooLong)} />
      <Line label="Claude was busy" value={count(wrong.busy)} />
      {withCredit ? <Line label="Out of credit" value={count(wrong.outOfCredit)} /> : null}
      <Line label="Bank texts Alfred couldn’t read" value={count(wrong.unreadBankTexts)} />
      <Line label="Emails that didn’t send" value={count(wrong.unsentEmails)} bad={wrong.unsentEmails > 0} />
    </section>
  );
}

function RepliesPanel({ report, className = "" }: { report: UsageReport; className?: string }) {
  const replies = report.replies;
  return (
    <section className={`team-card team-panel ${className}`} aria-label="Alfred's replies">
      <h2 className="team-title">Alfred’s replies</h2>
      <Line label="Chat turns" value={count(replies.turns)} />
      <Line label="Average reply time" value={`${(replies.averageMs / 1000).toFixed(1)} s`} />
      <Line label="Asked them to check" value={percent(replies.askedToCheck)} />
      <Line label="Couldn’t help" value={percent(replies.refused)} />
    </section>
  );
}

function ModelPanel({ report, limit }: { report: UsageReport; limit?: React.ReactNode }) {
  const { model, range } = report;
  const weekly = range === "all";
  return (
    <section className="team-card team-model" aria-label="Model use">
      <div className="team-panelHead"><h2 className="team-title">Model use</h2><Key first="Everyday model" second="Careful model" /></div>
      {limit}
      <div className="team-stats">
        <Stat label={range === "all" ? "Spent in total" : `Spent in ${RANGE_LABEL[range]}`} value={dollars(model.spentInRange)} />
        <Stat label="Calls" value={count(model.calls)} />
        <Stat label="Careful model" value={`${percent(model.carefulShare)} of calls`} />
        <Stat label="From cache" value={`${percent(model.cacheShare)} of input`} />
      </div>
      <div className="team-modelBody">
        <div>
          <span>{weekly ? "Spend per week" : "Spend per day"}</span>
          <Bars bars={model.spendPerDay} short />
          <Axis bars={model.spendPerDay} weekly={weekly} />
        </div>
        <div>
          <span>By what</span>
          {model.byPurpose.map((item) => <Line key={item.purpose} label={PURPOSE[item.purpose]} value={dollars(item.cost)} />)}
        </div>
      </div>
    </section>
  );
}

function lastActive(iso: string, now: Date) {
  const when = listWhen(iso, now);
  return /^\d{1,2}:\d{2}$/.test(when) ? "Today" : when;
}

function Tile({ label, value }: { label: string; value: string }) {
  return <div className="team-card team-count"><span>{label}</span><span>{value}</span></div>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="team-stat"><span>{label}</span><span>{value}</span></div>;
}

function Key({ first, second }: { first: string; second: string }) {
  return <div className="team-key" aria-hidden="true"><span>{first}</span><span>{second}</span></div>;
}

function Line({ label, value, bad = false }: { label: string; value: string; bad?: boolean }) {
  return <div className="team-line"><span>{label}</span><span className={bad ? "is-bad" : undefined}>{value}</span></div>;
}

function Track({ share, tone }: { share: number; tone?: "is-good" | "is-bad" }) {
  return <div className="team-track"><span className={tone} style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} /></div>;
}

function Share({ label, share, tone }: { label: string; share: number; tone?: "is-good" | "is-bad" }) {
  return (
    <div className="team-share">
      <div><span>{label}</span><span>{percent(share)}</span></div>
      <Track share={share} tone={tone} />
    </div>
  );
}

/** Stacked bars: the first value is the solid purple, any second sits on top in soft purple. */
function Bars({ bars, short = false }: { bars: Bar[]; short?: boolean }) {
  const most = Math.max(...bars.map((bar) => bar.values.reduce((sum, value) => sum + value, 0)), 0);
  const height = (value: number) => (most > 0 && value > 0 ? `max(2px, ${(value / most) * 100}%)` : "0");
  return (
    <div className={`team-bars${short ? " team-bars--short" : ""}`} role="img" aria-label={`${bars.length} bars`}>
      {bars.map((bar) => (
        <div key={bar.label}>
          {bar.values.length > 1 ? <span className="is-soft" style={{ height: height(bar.values[1]) }} /> : null}
          <span className="is-main" style={{ height: height(bar.values[0]) }} />
        </div>
      ))}
    </div>
  );
}

function Axis({ bars, weekly }: { bars: Bar[]; weekly: boolean }) {
  if (!bars.length) return null;
  const label = (key: string) => (weekly ? `Week of ${shortDay(`${key}T12:00:00Z`)}` : shortDay(`${key}T12:00:00Z`));
  return <div className="team-axis"><span>{label(bars[0].label)}</span><span>{label(bars.at(-1)!.label)}</span></div>;
}
