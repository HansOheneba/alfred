"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { AddPayment } from "@/app/components/add-payment";
import { useCategoryLook } from "@/app/components/category-catalog";
import { toneStyle, type CategoryTone } from "@/app/components/category-look";
import { money, plain, whole } from "@/app/components/money-format";
import { NoPaymentsArt } from "@/app/components/no-payments-art";
import { Icon } from "@/app/onboarding/parts";
import type { LedgerRow } from "@/lib/finance/analytics";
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
};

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

export function HomeScreen({ currency, today, monthly, monthCategories, budgets, recent, hasPayments }: HomeProps) {
  const categoryLook = useCategoryLook();
  const router = useRouter();
  const thisMonth = today.slice(0, 7);
  const first = monthly[0]?.month ?? thisMonth;
  const [month, setMonth] = useState(thisMonth);
  const [picking, setPicking] = useState(false);

  const totals = monthly.find((item) => item.month === month) ?? { income: 0, spent: 0 };
  const left = totals.income - totals.spent;
  const share = totals.income > 0 ? Math.min(100, Math.round((totals.spent / totals.income) * 100)) : null;

  const categories = monthCategories[month] ?? [];
  const named = categories.slice(0, NAMED);
  const rest = categories.slice(NAMED).reduce((sum, item) => sum + item.minor, 0);
  const slices = [...named.map((item) => ({ label: item.category, minor: item.minor, tone: categoryLook(item.category).tone })), ...(rest > 0 ? [{ label: "Everything else", minor: rest, tone: "other" as const }] : [])];
  const spentTotal = slices.reduce((sum, item) => sum + item.minor, 0);

  const monthBudgets = budgets.filter((budget) => budget.period === month && budget.currency === currency);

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
      <header className="home-top">
        <div className="switcher" role="group" aria-label="Month">
          <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}><Icon name="caret-left" /></button>
          <button type="button" className="current" aria-haspopup="dialog" onClick={() => setPicking(true)}>{monthName(month)}</button>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shift(month, 1))}><Icon name="caret-right" /></button>
        </div>
      </header>

      <section className="hero" aria-label={month === thisMonth ? "This month" : monthName(month)}>
        <div className="hero-main">
        <div className="left">
          <span className="label">{month === thisMonth ? "Left this month" : `Left in ${MONTHS[Number(month.slice(5, 7)) - 1]}`}</span>
          <span className="amount"><small>{left < 0 ? "−" : ""}{currency}</small> {plain(left)}</span>
        </div>
        <div className="flows">
          <div>
            <span className="label"><i><Icon name="caret-up" /></i>Income</span>
            <span className="value"><small>+{currency}</small> {plain(totals.income)}</span>
          </div>
          <div>
            <span className="label"><i><Icon name="caret-down" /></i>Spent</span>
            <span className="value"><small>−{currency}</small> {plain(totals.spent)}</span>
          </div>
        </div>
        {share !== null ? (
          <div className="share">
            <div className="track"><b style={{ width: `${share}%` }} /></div>
            <span className="label">Spent {share}% of income</span>
          </div>
        ) : null}
        </div>
        {spentTotal > 0 ? went("hero") : null}
      </section>

      {!hasPayments ? <FirstPayment /> : null}

      {spentTotal > 0 ? went("page") : null}

      {hasPayments ? (
        <div className="web-row web-only">
          <Compared month={month} currency={currency} monthly={monthly} monthCategories={monthCategories} slices={slices} />
          <LastMonths month={month} currency={currency} monthly={monthly} />
        </div>
      ) : null}

      <div className={`bottom-row${monthBudgets.length ? "" : " no-budgets"}`}>
      {monthBudgets.length ? (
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
                  <span className={`amt${income ? " in" : ""}`}>{income ? "+" : "−"}{money(row.minor, row.currency)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      </div>

      {hasPayments ? <AddPayment currency={currency} today={today} used={(monthCategories[thisMonth] ?? []).map((item) => item.category)} methods={[...new Set(recent.map((row) => row.paymentMethod.trim()).filter(Boolean))]} onSaved={() => router.refresh()} /> : null}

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
              <div className="name"><i aria-hidden="true" /><span>{row.label}</span><b className={change > 0 ? "up" : change < 0 ? "down" : ""}>{change === 0 ? "Same" : `${change > 0 ? "+" : "−"}${currency} ${whole(change)}`}</b></div>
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
        <div className="average"><span>Average kept each month</span><b className={kept < 0 ? "down" : ""}>{kept < 0 ? "−" : ""}{money(Math.abs(kept), currency)}</b></div>
      </div>
    </section>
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
              <td className={income ? "amt in" : "amt"}>{saved ? <span className="not-spending">Not spending</span> : null}{saved ? "" : income ? "+" : "−"}{money(row.minor, row.currency)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function FirstPayment() {
  return (
    <section className="card first" aria-labelledby="home-first">
      <NoPaymentsArt />
      <h2 id="home-first">Log your first payment</h2>
      <Link href="/chat" className="btn primary">Tell Alfred</Link>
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
