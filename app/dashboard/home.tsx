"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { AddPayment, PaymentForm } from "@/app/components/add-payment";
import { useCategoryLook } from "@/app/components/category-catalog";
import { toneStyle, type CategoryTone } from "@/app/components/category-look";
import { markFor, money, plain, signed, whole } from "@/app/components/money-format";
import { Icon } from "@/app/onboarding/parts";
import type { LedgerRow } from "@/lib/finance/analytics";
import type { TrackedCard as Tracked } from "@/lib/finance/budget-offer";
import { TrackedCard } from "@/app/components/tracked-card";
import { setupDone, setupExamples, setupGreeting, chatWith, type SetupStep } from "@/lib/web/home-setup";
import type { LedgerBudget } from "@/lib/web/ledger";
import type { MonthCategories } from "@/lib/web/overview-summary";
import "./home.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Where it went" names this many categories, then folds the rest into "Everything else". */
const NAMED = 3;
const RECENT = 4;
/** The web table has room for a few more. */
const RECENT_WEB = 6;
const CHART_MONTHS = 6;

export type HomeProps = {
  name: string;
  currency: string;
  /** Today in the person's timezone, "YYYY-MM-DD". */
  today: string;
  /** Income and spending for each of the last 12 months, oldest first. */
  monthly: { month: string; income: number; spent: number }[];
  monthCategories: MonthCategories;
  budgets: LedgerBudget[];
  recent: LedgerRow[];
  /** Whether they've logged anything at all. */
  hasPayments: boolean;
  /** For people who invest: what their investments are worth now. */
  investments?: HomeInvestments | null;
  /** The first-month checklist; Home shows it instead of the month's summary until every step is done. */
  steps?: SetupStep[];
  /** Categories they keep an eye on with no limit this month. */
  tracked?: Tracked[];
};

/** Investment amounts in `currency`: their own when today's rate is known, otherwise cedis, as the investments side keeps them. */
export type HomeInvestments = {
  /** The currency the amounts below are in; cedis when left out. */
  currency?: string;
  totalGhs: number;
  investedGhs: number | null;
  gainGhs: number | null;
  /** Put in so far this month. */
  thisMonthGhs: number;
  items: { id: string; name: string; detail: string; valueGhs: number | null; gainGhs: number | null }[];
};

const fromGhs = (value: number) => Math.round(value * 100);

const shift = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthName = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (date === yesterday.toISOString().slice(0, 10)) return "Yesterday";
  return `${Number(date.slice(8, 10))} ${SHORT[Number(date.slice(5, 7)) - 1]}`;
}

export function HomeScreen({ name, currency, today, monthly, monthCategories, budgets, recent, hasPayments, investments = null, steps = [], tracked = [] }: HomeProps) {
  const categoryLook = useCategoryLook();
  const router = useRouter();
  const thisMonth = today.slice(0, 7);
  const first = monthly[0]?.month ?? thisMonth;
  const [month, setMonth] = useState(thisMonth);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const used = (monthCategories[thisMonth] ?? []).map((item) => item.category);
  const methods = [...new Set(recent.map((row) => row.paymentMethod.trim()).filter(Boolean))];

  const totals = monthly.find((item) => item.month === month) ?? { income: 0, spent: 0 };
  const left = totals.income - totals.spent;
  const share = totals.income > 0 ? Math.min(100, Math.round((totals.spent / totals.income) * 100)) : null;

  const categories = monthCategories[month] ?? [];
  const named = categories.slice(0, NAMED);
  const rest = categories.slice(NAMED).reduce((sum, item) => sum + item.minor, 0);
  const slices = [...named.map((item) => ({ label: item.category, minor: item.minor, tone: categoryLook(item.category).tone })), ...(rest > 0 ? [{ label: "Everything else", minor: rest, tone: "other" as const }] : [])];
  const spentTotal = slices.reduce((sum, item) => sum + item.minor, 0);

  const monthBudgets = budgets.filter((budget) => budget.period === month && budget.currency === currency);
  const settingUp = steps.length > 0 && !setupDone(steps);
  const noSpendYet = steps.some((step) => step.key === "spent" && !step.done);
  // Budgets nobody has spent against yet fit on one line instead of a column of empty bars.
  const watching = month === thisMonth ? tracked : [];
  // Budgets and tracked categories nobody has spent on yet fit on one line instead of a column of empty rows.
  const budgetsReady = monthBudgets.length + watching.length > 0
    && monthBudgets.every((budget) => budget.spentMinor === 0)
    && watching.every((item) => item.spentMinor === 0 && !item.offerMinor);
  const budgetColumn = monthBudgets.length + watching.length > 0 && !budgetsReady;

  const went = (where: "hero" | "page") => (
    <section className={where === "hero" ? "went in-hero web-only" : "card went phone-only"} aria-labelledby={`home-went-${where}`}>
      <h2 id={`home-went-${where}`}>Where it went</h2>
      <div className="bar" aria-hidden="true">
        {slices.map((slice) => <i key={slice.label} style={{ ...toneStyle(slice.tone), flexGrow: slice.minor } as CSSProperties} />)}
      </div>
      <ul>
        {slices.map((slice) => (
          <li key={slice.label} style={toneStyle(slice.tone) as CSSProperties}><i aria-hidden="true" /><span>{slice.label}</span><b>{money(slice.minor, currency)}</b></li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="alfred-home">
      {hasPayments ? <header className="home-top">
        <div className="switcher" role="group" aria-label="Month">
          <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}><Icon name="caret-left" /></button>
          <button type="button" className="current" aria-haspopup="dialog" onClick={() => setPicking(true)}>{monthName(month)}</button>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shift(month, 1))}><Icon name="caret-right" /></button>
        </div>
      </header> : null}

      {settingUp ? <SetUp name={name} steps={steps} currency={currency} onMyself={() => setAdding(true)} /> : <section className="hero" aria-label={month === thisMonth ? "This month" : monthName(month)}>
        <div className="hero-main">
        <div className="left">
          <span className="label">{month === thisMonth ? "Left this month" : `Left in ${MONTHS[Number(month.slice(5, 7)) - 1]}`}</span>
          <span className="amount"><small>{left < 0 ? markFor("−", left) : ""}{currency}</small> {plain(left)}</span>
        </div>
        <div className="flows">
          <div>
            <span className="label"><i><Icon name="caret-up" /></i>Income</span>
            <span className="value"><small>{markFor("+", totals.income)}{currency}</small> {plain(totals.income)}</span>
          </div>
          <div>
            <span className="label"><i><Icon name="caret-down" /></i>Spent</span>
            <span className="value"><small>{markFor("−", totals.spent)}{currency}</small> {plain(totals.spent)}</span>
          </div>
        </div>
        {share !== null ? (
          <div className="share">
            <div className="track"><b style={{ width: `${share}%` }} /></div>
            <span className="label">Spent {share}% of income</span>
          </div>
        ) : null}
        {investments && investments.thisMonthGhs > 0 && month === thisMonth ? <span className="invested"><Icon name="chart-line-up" /><span>Invested</span><b>{(investments.currency ?? "GHS") === currency ? plain(fromGhs(investments.thisMonthGhs)) : money(fromGhs(investments.thisMonthGhs), investments.currency ?? "GHS")}</b></span> : null}
        </div>
        {spentTotal > 0 ? went("hero") : null}
      </section>}

      {settingUp && noSpendYet ? <WentPreview /> : null}

      {budgetsReady ? <BudgetsReady names={[...monthBudgets.map((budget) => budget.category), ...watching.map((item) => item.category)]} /> : null}

      {spentTotal > 0 ? went("page") : null}

      {hasPayments ? (
        <div className="web-row web-only">
          <Compared month={month} currency={currency} monthly={monthly} monthCategories={monthCategories} slices={slices} />
          <LastMonths month={month} currency={currency} monthly={monthly} />
        </div>
      ) : null}

      <div className={`bottom-row${budgetColumn && recent.length ? "" : " no-budgets"}`}>
      {budgetColumn ? (
        <section className="budgets-col" aria-labelledby="home-budgets">
          <div className="section-head"><h2 id="home-budgets">Budgets</h2><Link href="/budgets">All budgets<Icon name="caret-right" /></Link></div>
          <div className="card budgets">
            {monthBudgets.map((budget) => {
              const over = budget.spentMinor > budget.budgetMinor;
              const fill = budget.budgetMinor > 0 ? Math.min(100, (budget.spentMinor / budget.budgetMinor) * 100) : 100;
              return (
                <div key={budget.budgetId} className={`budget${over ? " over" : ""}`}>
                  <div className="row">
                    <span className="name">{budget.category}</span>
                    {over ? <span className="badge">Over budget</span> : null}
                    <span className="state">{over ? `${money(budget.spentMinor - budget.budgetMinor, currency)} over` : `${money(budget.remainingMinor, currency)} left`}</span>
                  </div>
                  <div className="track"><b style={{ width: `${fill}%` }} /></div>
                  <span className="of">{money(budget.spentMinor, currency)} of {plain(budget.budgetMinor)}</span>
                </div>
              );
            })}
            {watching.map((item) => (
              <TrackedCard key={`tracked-${item.category}`} item={item} currency={currency} month={thisMonth} compact
                onChange={(category, minor) => router.push(`/budgets?new=1&category=${encodeURIComponent(category)}&amount=${Math.round(minor / 100)}`)}
                onSaved={() => router.refresh()} />
            ))}
          </div>
        </section>
      ) : null}

      {recent.length ? (
        <section className="recent-col" aria-labelledby="home-recent">
          <div className="section-head"><h2 id="home-recent">Recent transactions</h2><Link href="/activity">See all<Icon name="caret-right" /></Link></div>
          <RecentTable rows={recent.slice(0, RECENT_WEB)} today={today} />
          <ul className="card recent phone-only">
            {recent.slice(0, RECENT).map((row) => {
              const look = categoryLook(row.category, row.type);
              const income = row.type === "income";
              return (
                <li key={row.id}>
                  <span className="badge-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
                  <span className="what"><b>{row.description || row.category}</b><small>{row.category} · {dayLabel(row.date, today)}</small></span>
                  {look.tone === "invest"
                    ? <span className="amt saved">{money(row.minor, row.currency)}<small>Not spending</small></span>
                    : <span className={`amt${income ? " in" : ""}`}>{signed(income ? "+" : "−", money(row.minor, row.currency))}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      </div>

      {investments && investments.items.length ? <Investments value={investments} currency={investments.currency ?? "GHS"} /> : null}

      {/* Nothing logged yet: the checklist offers both ways in, so there's no Add transaction. */}
      {hasPayments ? (
        <div className="add-slot">
          <AddPayment />
        </div>
      ) : null}
      {adding ? <div className="alfred-add"><PaymentForm currency={currency} today={today} used={used} methods={methods} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); router.refresh(); }} /></div> : null}

      {picking ? <MonthPicker month={month} first={first} last={thisMonth} onPick={(value) => { setMonth(value); setPicking(false); }} onClose={() => setPicking(false)} /> : null}
    </div>
  );
}

type Slice = { label: string; minor: number; tone: CategoryTone };

/** Web: this month's spending by category beside the month before ("Web / Overview · Compared with October"). */
function Compared({ month, currency, monthly, monthCategories, slices }: { month: string; currency: string; monthly: HomeProps["monthly"]; monthCategories: MonthCategories; slices: Slice[] }) {
  const before = shift(month, -1);
  const beforeName = MONTHS[Number(before.slice(5, 7)) - 1];
  const spent = monthly.find((item) => item.month === month)?.spent ?? 0;
  const spentBefore = monthly.find((item) => item.month === before)?.spent ?? 0;
  const beforeCategories = monthCategories[before] ?? [];
  const named = new Set(slices.filter((slice) => slice.label !== "Everything else").map((slice) => slice.label));
  const beforeOf = (label: string) => label === "Everything else"
    ? beforeCategories.filter((item) => !named.has(item.category)).reduce((sum, item) => sum + item.minor, 0)
    : beforeCategories.find((item) => item.category === label)?.minor ?? 0;
  const rows = slices.map((slice) => ({ ...slice, before: beforeOf(slice.label) }));
  const most = Math.max(1, ...rows.flatMap((row) => [row.minor, row.before]));
  if (!spentBefore && !beforeCategories.length) {
    return (
      <section className="compared" aria-labelledby="home-compared">
        <div className="section-head"><h2 id="home-compared">Compared with {beforeName}</h2></div>
        <EmptyCard icon="coins" title="Nothing to compare yet" text="Once you have a full month behind you, this shows how your spending in each category changed from last month: what went up, and what went down." />
      </section>
    );
  }
  return (
    <section className="compared" aria-labelledby="home-compared">
      <div className="section-head"><h2 id="home-compared">Compared with {beforeName}</h2></div>
      <div className="card">
        <div className="totals">
          <div><span>Spent so far</span><b>{money(spent, currency)}</b></div>
          <div className="then"><span>{beforeName}</span><b>{money(spentBefore, currency)}</b></div>
        </div>
        <div className="legend"><span className="now">{MONTHS[Number(month.slice(5, 7)) - 1]}</span><span className="then">{beforeName}</span></div>
        {rows.map((row) => {
          const change = row.minor - row.before;
          return (
            <div key={row.label} className="cat" style={toneStyle(row.tone) as CSSProperties}>
              <div className="name"><i aria-hidden="true" /><span>{row.label}</span><b className={change > 0 ? "up" : change < 0 ? "down" : ""}>{change === 0 ? "Same" : signed(change > 0 ? "+" : "−", `${currency} ${whole(change)}`)}</b></div>
              <div className="now-bar" style={{ width: `${(row.minor / most) * 100}%` }} />
              <div className="then-bar" style={{ width: `${(row.before / most) * 100}%` }} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Web: income beside spending for the six months up to the one shown ("Web / Overview · Last 6 months"). */
function LastMonths({ month, currency, monthly }: { month: string; currency: string; monthly: HomeProps["monthly"] }) {
  const months = Array.from({ length: CHART_MONTHS }, (_, index) => shift(month, index - CHART_MONTHS + 1));
  const rows = months.map((value) => { const found = monthly.find((item) => item.month === value); return { month: value, income: found?.income ?? 0, spent: found?.spent ?? 0 }; });
  const most = Math.max(1, ...rows.flatMap((row) => [row.income, row.spent]));
  const counted = rows.filter((row) => row.income || row.spent);
  const kept = counted.length ? Math.round(counted.reduce((sum, row) => sum + row.income - row.spent, 0) / counted.length) : 0;
  if (counted.length < 2) {
    return (
      <section className="months-chart" aria-labelledby="home-months">
        <div className="section-head"><h2 id="home-months">Last 6 months</h2></div>
        <EmptyCard icon="chart-line-up" title="Your months will line up here" text="Each month you log adds a pair of bars: what came in and what went out. After a few months you can see which way things are heading." />
      </section>
    );
  }
  return (
    <section className="months-chart" aria-labelledby="home-months">
      <div className="section-head"><h2 id="home-months">Last 6 months</h2></div>
      <div className="card">
        <div className="legend"><span className="in">Income</span><span className="out">Spent</span></div>
        <div className="chart" role="img" aria-label={rows.map((row) => `${SHORT[Number(row.month.slice(5, 7)) - 1]}: income ${money(row.income, currency)}, spent ${money(row.spent, currency)}`).join("; ")}>
          {rows.map((row) => (
            <div key={row.month} className={row.month === month ? "col current" : "col"}>
              <div className="bars">
                <i className="in" style={{ height: `${(row.income / most) * 100}%` }} />
                <i className="out" style={{ height: `${(row.spent / most) * 100}%` }} />
              </div>
              <span>{SHORT[Number(row.month.slice(5, 7)) - 1]}</span>
            </div>
          ))}
        </div>
        <div className="average"><span>Average kept each month</span><b className={kept < 0 ? "down" : ""}>{kept < 0 ? signed("−", money(Math.abs(kept), currency)) : money(kept, currency)}</b></div>
      </div>
    </section>
  );
}

/** A Home card with too little history yet: what it will show, instead of an empty chart ("Web / Overview · Not enough history"). */
function EmptyCard({ icon, title, text }: { icon: "coins" | "chart-line-up"; title: string; text: string }) {
  return (
    <div className="card empty">
      <span className="tile"><Icon name={icon} /></span>
      <b>{title}</b>
      <p>{text}</p>
    </div>
  );
}

/** Web: recent payments as a table ("Web / Overview · Recent transactions"). */
function RecentTable({ rows, today }: { rows: LedgerRow[]; today: string }) {
  const categoryLook = useCategoryLook();
  return (
    <table className="card recent-table web-only">
      <thead><tr><th scope="col">Transaction</th><th scope="col">Category</th><th scope="col">Date</th><th scope="col">Amount</th></tr></thead>
      <tbody>
        {rows.map((row) => {
          const look = categoryLook(row.category, row.type);
          const income = row.type === "income";
          const saved = look.tone === "invest";
          return (
            <tr key={row.id}>
              <td><span className="what"><span className="badge-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span><b>{row.description || row.category}</b></span></td>
              <td>{row.category}</td>
              <td>{dayLabel(row.date, today)}</td>
              <td className={income ? "amt in" : "amt"}>{saved ? <span className="not-spending">Not spending</span> : null}{saved ? money(row.minor, row.currency) : signed(income ? "+" : "−", money(row.minor, row.currency))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** "Investments": what they're worth, what went in, and each one ("Home · Investor"). */
/** In their own currency at today's rate, as on Activity; in cedis when there's no rate today. */
function Investments({ value, currency }: { value: HomeInvestments; currency: string }) {
  const growth = value.investedGhs && value.gainGhs !== null ? (value.gainGhs / value.investedGhs) * 100 : null;
  const worth = value.items.filter((item) => (item.valueGhs ?? 0) > 0);
  const shade = (index: number) => ({ opacity: [1, .6, .3][index] ?? .3 }) as CSSProperties;
  const change = (ghs: number) => signed(ghs < 0 ? "−" : "+", money(Math.abs(fromGhs(ghs)), currency));
  return (
    <section className="investments" aria-labelledby="home-investments">
      <div className="section-head"><h2 id="home-investments">Investments</h2><Link href="/activity?view=investments">See all<Icon name="caret-right" /></Link></div>
      <div className="card">
        <div className="summary">
          <div className="worth">
            <span>Your investments are worth</span>
            <div><b><small>{currency}</small> {plain(fromGhs(value.totalGhs))}</b>{growth !== null ? <span className={growth < 0 ? "growth down" : "growth"}>{signed(growth < 0 ? "−" : "+", `${Math.abs(growth).toFixed(1)}%`)} all time</span> : null}</div>
          </div>
          <div className="tiles">
            {value.investedGhs !== null ? <div><span>You put in</span><b>{money(fromGhs(value.investedGhs), currency)}</b></div> : null}
            {value.gainGhs !== null ? <div><span>Grown by</span><b className={value.gainGhs < 0 ? "down" : "up"}>{change(value.gainGhs)}</b></div> : null}
          </div>
          {worth.length ? <div className="allocation" aria-hidden="true">{worth.map((item, index) => <i key={item.id} style={{ ...shade(index), flexGrow: item.valueGhs ?? 0 }} />)}</div> : null}
        </div>
        <div className="holdings">
          <div className="head"><span>Investment</span><span>Worth now · growth</span></div>
          <ul>
            {value.items.map((item, index) => (
              <li key={item.id}>
                <i aria-hidden="true" style={shade(index)} />
                <span className="what"><b>{item.name}</b>{item.detail ? <small>{item.detail}</small> : null}</span>
                <span className="now"><b>{item.valueGhs === null ? "—" : money(fromGhs(item.valueGhs), currency)}</b>{item.gainGhs !== null ? <small className={item.gainGhs < 0 ? "down" : ""}>{change(item.gainGhs)}</small> : null}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

const STEP_ICON = { earned: "hand-coins", spent: "receipt", budgeted: "chart-pie-slice" } as const;

/** A new account's Home: three steps that tick themselves, and things to say to get going. */
function SetUp({ name, steps, currency, onMyself }: { name: string; steps: SetupStep[]; currency: string; onMyself: () => void }) {
  const done = steps.filter((step) => step.done).length;
  return (
    <section className="setup" aria-labelledby="home-setup">
      <div className="card setup-card">
        <div className="setup-head">
          <h2 id="home-setup">{setupGreeting(name)}</h2>
          <span className="count">{done} of {steps.length} done</span>
        </div>
        <div className="setup-track" aria-hidden="true"><b style={{ width: `${(done / steps.length) * 100}%` }} /></div>
        <ol className="steps">
          {steps.map((step) => (
            <li key={step.key} className={step.done ? "done" : undefined}>
              <Link href={step.href} className="step">
                <span className="mark">{step.done ? <Icon name="check" /> : <Icon name={STEP_ICON[step.key]} />}</span>
                <span className="label">{step.label}</span>
                {step.done ? <span className="sr-only">Done</span> : <Icon name="caret-right" className="i go" />}
              </Link>
              {step.key === "spent" && !step.done ? <button type="button" className="myself" onClick={onMyself}>Add it myself</button> : null}
            </li>
          ))}
        </ol>
      </div>
      <ul className="examples" aria-label="Things to tell Alfred">
        {setupExamples(currency).map((text) => (
          <li key={text}><Link href={chatWith(text)}><Icon name="chat-circle-dots" />{text}</Link></li>
        ))}
      </ul>
    </section>
  );
}

/** Before the first spend: a faded look at the card that will show where money goes. */
function WentPreview() {
  return (
    <div className="went-preview" role="note">
      <div className="bar" aria-hidden="true"><i /><i /><i /><i /></div>
      <span>Where your money goes shows here after your first spend</span>
    </div>
  );
}

/** Budgets with nothing spent yet, on one line. */
function BudgetsReady({ names }: { names: string[] }) {
  return (
    <section className="card budgets-ready" aria-label="Budgets">
      <span className="tile"><Icon name="chart-pie-slice" /></span>
      <p><b>{names.length} {names.length === 1 ? "budget" : "budgets"} ready</b><span>{names.join(", ")}</span></p>
      <Link href="/budgets">Budgets<Icon name="caret-right" /></Link>
    </section>
  );
}

function MonthPicker({ month, first, last, onPick, onClose }: { month: string; first: string; last: string; onPick: (month: string) => void; onClose: () => void }) {
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sheet.current?.querySelector<HTMLButtonElement>("button[aria-current]")?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="picker" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Choose a month" ref={sheet} onClick={(event) => event.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        <div className="year">
          <h2>{year}</h2>
          <button type="button" aria-label="Previous year" disabled={year <= Number(first.slice(0, 4))} onClick={() => setYear(year - 1)}><Icon name="caret-left" /></button>
          <button type="button" aria-label="Next year" disabled={year >= Number(last.slice(0, 4))} onClick={() => setYear(year + 1)}><Icon name="caret-right" /></button>
        </div>
        <div className="months">
          {SHORT.map((label, index) => {
            const value = `${year}-${String(index + 1).padStart(2, "0")}`;
            return <button key={value} type="button" disabled={value < first || value > last} aria-current={value === month ? "true" : undefined} onClick={() => onPick(value)}>{label}</button>;
          })}
        </div>
      </div>
    </div>
  );
}
