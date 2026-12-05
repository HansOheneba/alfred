"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";

import Link from "next/link";

import { useCategoryLook, useCustomCategories } from "@/app/components/category-catalog";
import { toneStyle } from "@/app/components/category-look";
import { Page, Sheet } from "@/app/components/form-kit";
import { brief, dayName, money, plain, plainBrief, signed, usedShare, wholeBrief } from "@/app/components/money-format";
import { NoPaymentsArt } from "@/app/components/no-payments-art";
import { BusyLabel } from "@/app/components/status";
import { TrackedCard } from "@/app/components/tracked-card";
import { Icon } from "@/app/onboarding/parts";
import type { LedgerRow } from "@/lib/finance/analytics";
import { budgetCategory } from "@/lib/finance/budget-save";
import type { TrackedCard as Tracked } from "@/lib/finance/budget-offer";
import { EXPENSE_CATEGORIES } from "@/lib/finance/categories";
import type { LedgerBudget } from "@/lib/web/ledger";
import { SET_BUDGET_IN_CHAT } from "@/lib/web/home-setup";
import "./budgets.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const shift = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** Days left in the month, counting today, or 0 once it's over. */
function daysLeft(month: string, today: string): number {
  if (month < today.slice(0, 7)) return 0;
  if (month > today.slice(0, 7)) return lastDay(month);
  return lastDay(month) - Number(today.slice(8, 10)) + 1;
}

export type BudgetsProps = {
  currency: string;
  today: string;
  budgets: LedgerBudget[];
  /** Categories they spend in, most used first, for picking a new budget. */
  used: string[];
  /** Opened from Home's "Set a budget": start on a new budget. */
  startNew?: boolean;
  /** With startNew, from a limit offer's "Change": the category and the amount to start from. */
  start?: { category: string; minor: number };
  /** Categories they keep an eye on with no limit this month. */
  tracked?: Tracked[];
};

export function BudgetsScreen({ currency, today, budgets, used, startNew = false, start, tracked = [] }: BudgetsProps) {
  const router = useRouter();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [open, setOpen] = useState<LedgerBudget | null>(null);
  const [editing, setEditing] = useState<{ budget: LedgerBudget | null; start?: { category: string; minor: number } } | null>(startNew ? { budget: null, start } : null);
  const first = useMemo(() => budgets.reduce((low, item) => (item.period < low ? item.period : low), thisMonth), [budgets, thisMonth]);

  const mine = budgets.filter((item) => item.period === month && item.currency === currency);
  const before = budgets.filter((item) => item.period === shift(month, -1) && item.currency === currency);
  const budgeted = mine.reduce((sum, item) => sum + item.budgetMinor, 0);
  const spent = mine.reduce((sum, item) => sum + item.spentMinor, 0);
  const left = budgeted - spent;
  const days = daysLeft(month, today);
  const overNames = mine.filter((item) => item.spentMinor > item.budgetMinor).map((item) => item.category);
  const over = overNames.length;
  const share = budgeted > 0 ? Math.min(100, Math.round((spent / budgeted) * 100)) : 0;
  // Over-budget ones first so they're seen, then the rest by name.
  const sorted = [...mine].sort((a, b) => Number(b.spentMinor > b.budgetMinor) - Number(a.spentMinor > a.budgetMinor) || a.category.localeCompare(b.category));

  const saved = () => { setEditing(null); setOpen(null); router.refresh(); };
  // Tracked categories are this month's: what went on each so far.
  const watching = month === thisMonth ? tracked.filter((item) => !mine.some((budget) => budget.category === item.category)) : [];
  const change = (category: string, minor: number) => setEditing({ budget: null, start: { category, minor } });

  return (
    <div className="alfred-budgets">
      <header className="month-row">
        <div className="switcher" role="group" aria-label="Month">
          <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}><Icon name="caret-left" /></button>
          <span className="current">{monthName(month)} {month.slice(0, 4)}</span>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shift(month, 1))}><Icon name="caret-right" /></button>
        </div>
        {sorted.length || watching.length ? <Link href={SET_BUDGET_IN_CHAT} className="new-budget"><Icon name="chat-circle-dots" />Set a budget with Alfred</Link> : null}
      </header>

      {mine.length ? (
        <section className="hero" aria-label="Your budgets this month">
          <div className="left">
            <span className="label">{left < 0 ? "Over your budgets" : "Left in your budgets"}</span>
            <span className="amount"><small>{currency}</small> {plainBrief(left)}</span>
            <span className="label">of {brief(budgeted, currency)} budgeted for {monthName(month)}</span>
          </div>
          <div className="track"><b style={{ width: `${share}%` }} /></div>
          <div className="stats">
            <div><span>Days left</span><b>{days}</b></div>
            <div><span><i className="phone">Per day</i><i className="web">You can spend</i></span><b>{days > 0 && left > 0 ? <>{currency} {wholeBrief(Math.floor(left / days))}<i className="web"> a day</i></> : "—"}</b></div>
            <div><span><i className="phone">Over</i><i className="web">Over budget</i></span><b className={over ? "warn" : undefined}><i className="phone">{over === 1 ? "1 budget" : `${over} budgets`}</i><i className="web">{over ? overNames.join(", ") : "None"}</i></b></div>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="budgets-list">
        {sorted.length || watching.length ? (
          <>
            <div className="section-head">
              <h2 id="budgets-list">Your budgets</h2>
              <Link href={SET_BUDGET_IN_CHAT}>Set a budget with Alfred<Icon name="caret-right" /></Link>
            </div>
            {sorted.length ? (
              <ul className="card list">
                {sorted.map((item) => <BudgetRow key={item.budgetId} budget={item} currency={currency} onOpen={() => setOpen(item)} />)}
              </ul>
            ) : null}
            {watching.length ? (
              <div className="tracked-list">
                {watching.map((item) => <TrackedCard key={item.category} item={item} currency={currency} month={thisMonth} onChange={change} onSaved={() => router.refresh()} />)}
              </div>
            ) : null}
            <ul className="grid">
              {sorted.map((item) => <BudgetCard key={item.budgetId} budget={item} currency={currency} onOpen={() => setOpen(item)} />)}
              {watching.map((item) => <li key={`tracked-${item.category}`} className="tracked-cell"><TrackedCard item={item} currency={currency} month={thisMonth} onChange={change} onSaved={() => router.refresh()} /></li>)}
            </ul>
            <button type="button" className="manual" onClick={() => setEditing({ budget: null })}>Set it manually</button>
          </>
        ) : (
          <div className="empty">
            <NoPaymentsArt budgets />
            <h2 id="budgets-list">No budgets for {monthName(month)}</h2>
            {before.length ? <CopyBudgets from={before} month={month} onDone={() => router.refresh()} /> : null}
            <Link href={SET_BUDGET_IN_CHAT} className={before.length ? "btn quiet" : "btn"}>Set a budget with Alfred</Link>
            <button type="button" className="manual" onClick={() => setEditing({ budget: null })}>Set it manually</button>
          </div>
        )}
      </section>

      <div className="alfred-add">
        {open ? <BudgetPage budget={open} month={month} today={today} onClose={() => setOpen(null)} onEdit={() => setEditing({ budget: open })} /> : null}
        {editing ? <BudgetSheet budget={editing.budget} start={editing.start} month={month} currency={currency} used={used} taken={mine.map((item) => item.category)} onClose={() => setEditing(null)} onSaved={saved} /> : null}
      </div>
    </div>
  );
}

function BudgetRow({ budget, currency, onOpen }: { budget: LedgerBudget; currency: string; onOpen: () => void }) {
  const over = budget.spentMinor > budget.budgetMinor;
  const fill = budget.budgetMinor > 0 ? Math.min(100, (budget.spentMinor / budget.budgetMinor) * 100) : 100;
  return (
    <li className={over ? "over" : undefined}>
      <button type="button" onClick={onOpen}>
        <span className="row">
          <span className="name">{budget.category}</span>
          {over ? <span className="tag">Over budget</span> : null}
          <span className="state">{over ? `${brief(budget.spentMinor - budget.budgetMinor, currency)} over` : `${brief(budget.remainingMinor, currency)} left`}</span>
        </span>
        <span className="bar"><b style={{ width: `${fill}%` }} /></span>
        <span className="of">{brief(budget.spentMinor, currency)} of {brief(budget.budgetMinor, "").trim()}</span>
      </button>
    </li>
  );
}

/** On web, each budget is a card in a grid. */
function BudgetCard({ budget, currency, onOpen }: { budget: LedgerBudget; currency: string; onOpen: () => void }) {
  const look = useCategoryLook()(budget.category);
  const over = budget.spentMinor > budget.budgetMinor;
  const share = budget.budgetMinor > 0 ? Math.round((budget.spentMinor / budget.budgetMinor) * 100) : 100;
  return (
    <li className={over ? "over" : undefined}>
      <button type="button" onClick={onOpen}>
        <span className="head">
          <span className="badge-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
          <span className="name"><b>{budget.category}</b><small>{over ? `${brief(budget.spentMinor - budget.budgetMinor, currency)} over` : `${brief(budget.remainingMinor, currency)} left`}</small></span>
          <span className="share">{usedShare(budget.spentMinor, budget.budgetMinor)}</span>
        </span>
        <span className="bar"><b style={{ width: `${Math.min(100, share)}%` }} /></span>
        <span className="of">{brief(budget.spentMinor, currency)} of {brief(budget.budgetMinor, "").trim()}</span>
      </button>
    </li>
  );
}

/** A new month starts empty; one tap carries last month's budgets over. */
function CopyBudgets({ from, month, onDone }: { from: LedgerBudget[]; month: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  // The copied budgets show once the page refreshes; the button spins until they do.
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const copy = async () => {
    setBusy(true);
    setError("");
    const results = await Promise.all(from.map((item) => fetch("/api/budgets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category: item.category, amount: item.amount, period: month }) }).then((response) => response.ok).catch(() => false)));
    if (results.every(Boolean)) startRefresh(onDone);
    else setError(results.some(Boolean) ? "Some budgets didn’t copy. Try again." : "Couldn’t copy them. Try again.");
    setBusy(false);
  };
  return (
    <>
      <button type="button" className="btn" disabled={busy || refreshing} aria-busy={busy || refreshing} onClick={() => void copy()}><BusyLabel busy={busy || refreshing}>{`Use ${monthName(from[0].period)}’s budgets`}</BusyLabel></button>
      {error ? <p className="problem" role="alert">{error}</p> : null}
    </>
  );
}

const PAGE_LIMIT = 6;

/** One budget: how it's going and the payments that count toward it. */
function BudgetPage({ budget, month, today, onClose, onEdit }: { budget: LedgerBudget; month: string; today: string; onClose: () => void; onEdit: () => void }) {
  const look = useCategoryLook();
  const budgetLook = look(budget.category);
  const over = budget.spentMinor > budget.budgetMinor;
  const fill = budget.budgetMinor > 0 ? Math.min(100, (budget.spentMinor / budget.budgetMinor) * 100) : 100;
  const days = daysLeft(month, today);
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      // Newest first, so stop once a page reaches back before this month.
      const found: LedgerRow[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < PAGE_LIMIT; page++) {
        const params = new URLSearchParams({ range: "all", tx_type: "expense", tx_cats: JSON.stringify([budget.category]) });
        if (cursor) params.set("cursor", cursor);
        const response = await fetch(`/api/overview/transactions?${params}`, { cache: "no-store" });
        const body = await response.json() as { ok?: boolean; page?: { rows: LedgerRow[]; nextCursor: string | null } };
        if (!response.ok || !body.ok || !body.page) throw new Error("load");
        found.push(...body.page.rows.filter((row) => row.date.startsWith(month)));
        cursor = body.page.nextCursor;
        if (!cursor || body.page.rows.some((row) => row.date < `${month}-01`)) break;
      }
      return found;
    };
    load().then((found) => { if (live) setRows(found); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [budget.category, month]);

  return (
    <Page label={`${budget.category} budget`} onClose={onClose}>
      <div className="top">
        <button type="button" className="round back" aria-label="Back" onClick={onClose}><Icon name="caret-left" /></button>
        <h2 className="panel-title">{budget.category}</h2>
        <button type="button" className="pill" onClick={onEdit}><Icon name="pencil-simple" />Edit</button>
        <button type="button" className="close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="summary">
        <div className="head">
          <span className="big-tile" style={toneStyle(budgetLook.tone) as CSSProperties}><Icon name={budgetLook.icon} /></span>
          <span className="name"><b>{budget.category}</b><small>{monthName(month)}</small></span>
          {over ? <span className="tag">Over budget</span> : null}
        </div>
        <p className="spent"><b>{money(budget.spentMinor, budget.currency)}</b><span>of {money(budget.budgetMinor, budget.currency)}</span></p>
        <span className={`bar thick${over ? " over" : ""}`}><b style={{ width: `${fill}%` }} /></span>
        <p className="foot">
          <span className={over ? "warn" : undefined}>{over ? `${money(budget.spentMinor - budget.budgetMinor, budget.currency)} over` : `${money(budget.remainingMinor, budget.currency)} left`}</span>
          <span>{days > 0 ? `${days} ${days === 1 ? "day" : "days"} left` : "Month ended"}</span>
        </p>
      </div>
      <div className="section-head">
        <h2>Payments</h2>
        {rows ? <small>{rows.length} {month === today.slice(0, 7) ? "this month" : `in ${monthName(month)}`}</small> : null}
      </div>
      {failed ? <p className="problem" role="alert">Payments couldn’t be loaded.</p> : rows === null ? <p className="loading" role="status">Loading…</p> : rows.length ? (
        <ul className="card payments">
          {rows.map((row) => (
            <li key={row.id}>
              <span className="badge-icon" style={toneStyle(budgetLook.tone) as CSSProperties}><Icon name={budgetLook.icon} /></span>
              <span className="what"><b>{row.description || row.category}</b><small>{dayName(row.date, today)}</small></span>
              <span className="amt">{signed("−", money(row.minor, row.currency))}</span>
            </li>
          ))}
        </ul>
      ) : <p className="loading">Nothing spent on {budget.category} in {monthName(month)} yet.</p>}
    </Page>
  );
}

/** Set a budget's amount for the month, or make a new one. */
function BudgetSheet({ budget, start, month, currency, used, taken, onClose, onSaved }: {
  budget: LedgerBudget | null;
  /** From a limit offer's "Change": the category, and the offered amount to start from. */
  start?: { category: string; minor: number };
  month: string;
  currency: string;
  used: string[];
  taken: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const look = useCategoryLook();
  const custom = useCustomCategories();
  const [category, setCategory] = useState(budget?.category ?? start?.category ?? "");
  const [amount, setAmount] = useState(budget ? plain(budget.budgetMinor).replace(/,/g, "") : start ? String(Math.round(start.minor / 100)) : "");
  const [busy, setBusy] = useState(false);
  // Saved: the sheet stays, its button spinning, until the refreshed budgets are on screen.
  const [refreshing, startRefresh] = useTransition();
  const working = busy || refreshing;
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const amountField = useRef<HTMLInputElement>(null);
  // With the category known, the amount is what's left to type.
  useEffect(() => { if (category) amountField.current?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (item: string) => { setCategory(item); amountField.current?.focus({ preventScroll: true }); };
  const choices = useMemo(() => {
    const own = custom.filter((item) => item.type === "expense").map((item) => item.name);
    // Spending only: money-in categories never get a budget (the save checks this too).
    return [...new Set([...used, ...own, ...EXPENSE_CATEGORIES])].filter((item) => budgetCategory(item, custom).ok && !taken.includes(item) && item !== "Savings");
  }, [custom, taken, used]);
  const quick = useMemo(() => quickAmounts(budget?.budgetMinor ?? budget?.spentMinor ?? start?.minor ?? 0), [budget, start]);
  const minor = Math.round(Number(amount.replace(/,/g, "")) * 100);
  const selectedLook = look(category || "Misc");

  const save = async () => {
    setBusy(true);
    setError("");
    const response = await fetch("/api/budgets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category, amount: amount.replace(/,/g, "").trim(), period: month }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    if (response?.ok && body?.ok) startRefresh(onSaved);
    else setError(body?.text || "Couldn’t save that budget.");
    setBusy(false);
  };
  const remove = async () => {
    if (!budget) return;
    setBusy(true);
    setError("");
    const response = await fetch("/api/budgets", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ budgetId: budget.budgetId }) }).catch(() => null);
    if (response?.ok) startRefresh(onSaved);
    else setError("Couldn’t remove that budget.");
    setBusy(false);
  };

  return (
    <Sheet label={budget ? `${budget.category} budget` : "New budget"} onClose={onClose}>
      <div className="sheet-title">
        {category ? <span className="mid-tile" style={toneStyle(selectedLook.tone) as CSSProperties}><Icon name={selectedLook.icon} /></span> : null}
        <h2>{category ? `${category} each month` : "New budget"}</h2>
        <button type="button" className="close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </div>
      {!budget && !start ? (
        <div className="pick">
          {choices.slice(0, 12).map((item) => {
            const itemLook = look(item);
            return <button key={item} type="button" className="with-tile" aria-pressed={category === item} onClick={() => pick(item)}><span className="tile" style={toneStyle(itemLook.tone) as CSSProperties}><Icon name={itemLook.icon} /></span>{item}</button>;
          })}
        </div>
      ) : null}
      <label className="budget-amount">
        <span>{currency}</span>
        <input ref={amountField} inputMode="decimal" aria-label="Amount each month" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>
      {quick.length ? (
        <div className="quick" role="group" aria-label="Quick amounts">
          {quick.map((value) => <button key={value} type="button" aria-pressed={minor === value * 100} onClick={() => setAmount(String(value))}>{value.toLocaleString("en-US")}</button>)}
        </div>
      ) : null}
      {error ? <p className="problem" role="alert">{error}</p> : null}
      <div className="actions">
        <button type="button" className="btn save" disabled={working || !category || !(minor > 0)} aria-busy={working && !removing} onClick={() => void save()}><BusyLabel busy={working && !removing}>Save</BusyLabel></button>
        {budget ? (
          removing ? (
            <div className="confirm">
              <button type="button" className="btn quiet" disabled={working} onClick={() => setRemoving(false)}>Keep it</button>
              <button type="button" className="btn danger" disabled={working} aria-busy={working} onClick={() => void remove()}><BusyLabel busy={working}>Remove</BusyLabel></button>
            </div>
          ) : <button type="button" className="remove" onClick={() => setRemoving(true)}>Remove this budget</button>
        ) : null}
        {removing ? null : <button type="button" className="cancel" onClick={onClose}>Cancel</button>}
      </div>
    </Sheet>
  );
}

/** Four round amounts from the current one up, in steps that suit its size. */
export function quickAmounts(minor: number): number[] {
  const base = Math.round(minor / 100);
  if (base <= 0) return [100, 200, 500, 1000];
  const step = base >= 5000 ? 500 : base >= 1000 ? 100 : base >= 200 ? 100 : 50;
  const middle = Math.round(base / step) * step;
  const start = Math.max(step, middle);
  return [start, start + step, start + 2 * step, start + 3 * step];
}

