"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { categoryLook, toneStyle } from "@/app/components/category-look";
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

/** "GHS 1,480.00", the way the design writes money. */
export function money(minor: number, currency: string): string {
  const value = (Math.abs(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${minor < 0 ? "−" : ""}${currency} ${value}`;
}
const plain = (minor: number) => (Math.abs(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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

export function HomeScreen({ name, currency, today, monthly, monthCategories, budgets, recent, hasPayments }: HomeProps) {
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

  return (
    <div className="alfred-home">
      <header className="home-top">
        <div className="switcher" role="group" aria-label="Month">
          <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}><Icon name="caret-left" /></button>
          <button type="button" className="current" aria-haspopup="dialog" onClick={() => setPicking(true)}>{monthName(month)}</button>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shift(month, 1))}><Icon name="caret-right" /></button>
        </div>
        <Link href="/settings" className="profile" aria-label="Your profile">{(name.trim()[0] ?? "A").toUpperCase()}</Link>
      </header>

      <section className="hero" aria-label={month === thisMonth ? "This month" : monthName(month)}>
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
      </section>

      {!hasPayments ? <FirstPayment /> : null}

      {spentTotal > 0 ? (
        <section className="card went" aria-labelledby="home-went">
          <h2 id="home-went">Where it went</h2>
          <div className="bar" aria-hidden="true">
            {slices.map((slice) => <i key={slice.label} style={{ ...toneStyle(slice.tone), flexGrow: slice.minor } as CSSProperties} />)}
          </div>
          <ul>
            {slices.map((slice) => (
              <li key={slice.label} style={toneStyle(slice.tone) as CSSProperties}><i aria-hidden="true" /><span>{slice.label}</span><b>{money(slice.minor, currency)}</b></li>
            ))}
          </ul>
        </section>
      ) : null}

      {monthBudgets.length ? (
        <section aria-labelledby="home-budgets">
          <div className="section-head"><h2 id="home-budgets">Budgets</h2><Link href="/settings#budgets">All budgets<Icon name="caret-right" /></Link></div>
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
        <section aria-labelledby="home-recent">
          <div className="section-head"><h2 id="home-recent">Recent transactions</h2><Link href="/accounts">See all<Icon name="caret-right" /></Link></div>
          <ul className="card recent">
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

      {hasPayments ? <Link href="/chat" className="add"><Icon name="plus" />Add transaction</Link> : null}

      {picking ? <MonthPicker month={month} first={first} last={thisMonth} onPick={(value) => { setMonth(value); setPicking(false); }} onClose={() => setPicking(false)} /> : null}
    </div>
  );
}

function FirstPayment() {
  return (
    <section className="card first" aria-labelledby="home-first">
      <div className="art" aria-hidden="true">
        <span className="glow" />
        <span className="pay a" style={toneStyle("eating") as CSSProperties}><i><Icon name="fork-knife" /></i><b /><s /><u /></span>
        <span className="pay b" style={toneStyle("transport") as CSSProperties}><i><Icon name="car" /></i><b /><s /><u /></span>
        <span className="pay c" style={toneStyle("groceries") as CSSProperties}><i><Icon name="shopping-cart" /></i><b /><s /><u /></span>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture of Alfred */}
        <img src="/onboarding/alfred-body.png" alt="" className="bot" />
        <span className="plus"><Icon name="plus" /></span>
        <span className="dot d1" /><span className="dot d2" /><span className="dot d3" />
      </div>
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
