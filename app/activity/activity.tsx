"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { categoryLook, toneStyle } from "@/app/components/category-look";
import { dayName, money, shortDate, whole } from "@/app/components/money-format";
import { NoPaymentsArt } from "@/app/components/no-payments-art";
import { Icon } from "@/app/onboarding/parts";
import type { LedgerRow } from "@/lib/finance/analytics";
import type { OverviewTransactionPage } from "@/lib/web/overview-transactions";
import "./activity.css";

type Show = "all" | "expense" | "income";
type Query = { type: Show; categories: string[]; paid: string[]; search: string };
type List = { rows: LedgerRow[]; total: number; nextCursor: string | null };

const EMPTY: Query = { type: "all", categories: [], paid: [], search: "" };
/** Payments logged here have a transaction id; bank and accounting rows are edited elsewhere. */
const editable = (row: LedgerRow) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id);
const method = (row: LedgerRow) => row.paymentMethod.trim() || "Manual / cash";
const signed = (row: LedgerRow) => (row.type === "income" ? "+" : "−") + money(row.minor, row.currency);

function params(query: Query, cursor: string | null): string {
  const out = new URLSearchParams({ range: "all", tx_q: query.search.trim(), tx_type: query.type, tx_category: "all", tx_sort: "date-desc" });
  if (query.categories.length) out.set("tx_cats", JSON.stringify(query.categories));
  if (query.paid.length) out.set("tx_paid", JSON.stringify(query.paid));
  if (cursor) out.set("cursor", cursor);
  return out.toString();
}

async function fetchPage(query: Query, cursor: string | null): Promise<OverviewTransactionPage> {
  const response = await fetch(`/api/overview/transactions?${params(query, cursor)}`, { cache: "no-store" });
  const body = await response.json().catch(() => null) as { ok?: boolean; page?: OverviewTransactionPage; text?: string } | null;
  if (!response.ok || !body?.ok || !body.page) throw new Error(body?.text || "Your payments could not be loaded.");
  return body.page;
}

export function ActivityScreen({ currency, today, month, firstPage }: { currency: string; today: string; month: { income: number; spent: number }; firstPage: OverviewTransactionPage }) {
  const router = useRouter();
  const [query, setQuery] = useState<Query>(EMPTY);
  const [list, setList] = useState<List>({ rows: firstPage.rows, total: firstPage.total, nextCursor: firstPage.nextCursor });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [open, setOpen] = useState<LedgerRow | null>(null);
  const [editing, setEditing] = useState<LedgerRow | null>(null);
  const categories = useMemo(() => firstPage.categories, [firstPage.categories]);
  const methods = useMemo(() => firstPage.methods ?? [], [firstPage.methods]);
  const request = useRef(0);
  const shown = useRef(query);

  const reload = useCallback(async (next: Query) => {
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const page = await fetchPage(next, null);
      if (id === request.current) setList({ rows: page.rows, total: page.total, nextCursor: page.nextCursor });
    } catch (problem) {
      if (id === request.current) setError(problem instanceof Error ? problem.message : "Your payments could not be loaded.");
    } finally {
      if (id === request.current) setBusy(false);
    }
  }, []);

  // Filters apply at once; typing waits a moment so each key isn't a request.
  useEffect(() => {
    if (query === shown.current) return;
    const timer = window.setTimeout(() => { shown.current = query; void reload(query); }, query.search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query, reload]);

  const more = useCallback(async () => {
    if (busy || !list.nextCursor) return;
    const id = request.current;
    setBusy(true);
    try {
      const page = await fetchPage(query, list.nextCursor);
      if (id === request.current) setList((current) => ({ rows: [...current.rows, ...page.rows], total: page.total, nextCursor: page.nextCursor }));
    } catch {
      // Records changed under us: start again from the top.
      if (id === request.current) void reload(query);
    } finally {
      if (id === request.current) setBusy(false);
    }
  }, [busy, list.nextCursor, query, reload]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !list.nextCursor) return;
    const watcher = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void more(); }, { rootMargin: "400px" });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [list.nextCursor, more]);

  const changed = useCallback(() => {
    setOpen(null);
    setEditing(null);
    void reload(query);
    router.refresh();
  }, [query, reload, router]);

  const filtered = query.categories.length > 0 || query.paid.length > 0;
  const nothingYet = list.total === 0 && query.type === "all" && !filtered && !query.search;

  if (searching) {
    return (
      <div className="alfred-activity">
        <SearchView
          query={query}
          list={list}
          busy={busy}
          today={today}
          onSearch={(search) => setQuery((current) => ({ ...current, search }))}
          onCancel={() => { setSearching(false); setQuery((current) => ({ ...current, search: "" })); }}
          onOpen={setOpen}
        />
        <div ref={sentinel} />
        {open ? <Detail row={open} today={today} onClose={() => setOpen(null)} onEdit={() => setEditing(open)} onDeleted={changed} /> : null}
        {editing ? <Edit row={editing} today={today} categories={categories} methods={methods} onClose={() => setEditing(null)} onSaved={changed} /> : null}
      </div>
    );
  }

  return (
    <div className="alfred-activity">
      <div className="search-row">
        <button type="button" className="field" onClick={() => setSearching(true)}>
          <Icon name="magnifying-glass" />
          <span>Search payments or ask Alfred</span>
        </button>
        <button type="button" className={`round${filtered ? " on" : ""}`} aria-label="Filters" onClick={() => setFiltering(true)}><Icon name="sliders" /></button>
      </div>

      <div className="chips" role="group" aria-label="Show">
        {([["all", "All"], ["expense", "Spending"], ["income", "Income"]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={query.type === value} onClick={() => setQuery((current) => ({ ...current, type: value }))}>{label}</button>
        ))}
      </div>

      {nothingYet ? null : (
        <div className="month" aria-label="This month">
          <div><span className="label"><i className="up"><Icon name="caret-up" /></i>In</span><b className="in">+{currency} {whole(month.income)}</b></div>
          <div><span className="label"><i className="down"><Icon name="caret-down" /></i>Out</span><b className="out">−{currency} {whole(month.spent)}</b></div>
        </div>
      )}

      {error ? <p className="problem" role="alert">{error} <button type="button" onClick={() => void reload(query)}>Try again</button></p> : null}

      {nothingYet ? (
        <section className="empty" aria-labelledby="activity-empty">
          <NoPaymentsArt />
          <h2 id="activity-empty">No payments yet</h2>
          <Link href="/chat" className="btn">Add transaction</Link>
        </section>
      ) : list.total === 0 && !busy ? (
        <section className="empty small" aria-labelledby="activity-none">
          <h2 id="activity-none">Nothing matches</h2>
          <button type="button" className="btn quiet" onClick={() => setQuery(EMPTY)}>Clear filters</button>
        </section>
      ) : (
        <Days rows={list.rows} today={today} currency={currency} onOpen={setOpen} />
      )}

      <div ref={sentinel} className="sentinel" aria-hidden="true" />
      {busy && list.rows.length ? <p className="loading" role="status">Loading…</p> : null}

      {nothingYet ? null : <Link href="/chat" className="add"><Icon name="plus" />Add transaction</Link>}

      {filtering ? (
        <Filters
          query={query}
          categories={categories}
          methods={methods}
          onClose={() => setFiltering(false)}
          onApply={(next) => { setQuery(next); setFiltering(false); }}
        />
      ) : null}
      {open ? <Detail row={open} today={today} onClose={() => setOpen(null)} onEdit={() => setEditing(open)} onDeleted={changed} /> : null}
      {editing ? <Edit row={editing} today={today} categories={categories} methods={methods} onClose={() => setEditing(null)} onSaved={changed} /> : null}
    </div>
  );
}

function Days({ rows, today, currency, onOpen }: { rows: LedgerRow[]; today: string; currency: string; onOpen: (row: LedgerRow) => void }) {
  const days: { date: string; rows: LedgerRow[]; net: number }[] = [];
  for (const row of rows) {
    const last = days.at(-1);
    const day = last?.date === row.date ? last : (days.push({ date: row.date, rows: [], net: 0 }), days.at(-1)!);
    day.rows.push(row);
    day.net += row.type === "income" ? row.minor : -row.minor;
  }
  return (
    <>
      {days.map((day) => {
        const name = dayName(day.date, today);
        return (
          <section key={day.date} className="day" aria-label={name}>
            <header>
              <h2>{name}</h2>
              {name === "Today" || name === "Yesterday" ? <span className="date">{shortDate(day.date)}</span> : null}
              <span className="net">{day.net >= 0 ? "+" : "−"}{money(Math.abs(day.net), currency)}</span>
            </header>
            <ul className="card">
              {day.rows.map((row) => (
                <li key={row.id}>
                  <Row row={row} sub={`${row.category} · ${method(row)}`} onOpen={onOpen} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function Row({ row, sub, onOpen, title }: { row: LedgerRow; sub: string; onOpen: (row: LedgerRow) => void; title?: ReactNode }) {
  const look = categoryLook(row.category, row.type);
  return (
    <button type="button" className="row" onClick={() => onOpen(row)}>
      <span className="badge-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
      <span className="what"><b>{title ?? (row.description || row.category)}</b><small>{sub}</small></span>
      <span className={`amt${row.type === "income" ? " in" : ""}`}>{signed(row)}</span>
    </button>
  );
}

function Highlight({ text, term }: { text: string; term: string }) {
  const at = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + term.length)}</mark>{text.slice(at + term.length)}</>;
}

function SearchView({ query, list, busy, today, onSearch, onCancel, onOpen }: { query: Query; list: List; busy: boolean; today: string; onSearch: (value: string) => void; onCancel: () => void; onOpen: (row: LedgerRow) => void }) {
  const term = query.search.trim();
  const total = list.rows.reduce((sum, row) => sum + (row.type === "income" ? row.minor : -row.minor), 0);
  const currency = list.rows[0]?.currency ?? "";
  return (
    <>
      <div className="search-row">
        <label className="field live">
          <Icon name="magnifying-glass" />
          <input autoFocus type="search" enterKeyHint="search" aria-label="Search payments" value={query.search} onChange={(event) => onSearch(event.target.value)} />
          {query.search ? <button type="button" className="clear" aria-label="Clear search" onClick={() => onSearch("")}><Icon name="x" /></button> : null}
        </label>
        <button type="button" className="cancel" onClick={onCancel}>Cancel</button>
      </div>
      {term ? (
        <>
          <div className="summary">
            <h2>{busy && !list.rows.length ? "Searching…" : `${list.total} ${list.total === 1 ? "payment" : "payments"}`}</h2>
            {!list.nextCursor && list.rows.length ? <span>{total >= 0 ? "+" : "−"}{money(Math.abs(total), currency)}</span> : null}
          </div>
          {list.rows.length ? (
            <ul className="card results">
              {list.rows.map((row) => (
                <li key={row.id}><Row row={row} sub={`${row.category} · ${dayName(row.date, today)}`} onOpen={onOpen} title={<Highlight text={row.description || row.category} term={term} />} /></li>
              ))}
            </ul>
          ) : null}
          <Link className="ask" href={`/chat?question=${encodeURIComponent(`Tell me about my payments for "${term}"`)}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture of Alfred */}
            <img src="/onboarding/alfred-body.png" alt="" />
            <span>Ask Alfred about &quot;{term}&quot;</span>
            <Icon name="caret-right" />
          </Link>
        </>
      ) : null}
    </>
  );
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

function Filters({ query, categories, methods, onClose, onApply }: { query: Query; categories: string[]; methods: string[]; onClose: () => void; onApply: (query: Query) => void }) {
  const [draft, setDraft] = useState<Query>(query);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetchPage(draft, null).then((page) => { if (live) setCount(page.total); }, () => { if (live) setCount(null); });
    return () => { live = false; };
  }, [draft]);
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  return (
    <Sheet label="Filters" onClose={onClose}>
      <div className="sheet-title"><h2>Filters</h2><button type="button" onClick={() => setDraft({ ...EMPTY, search: draft.search })}>Clear</button></div>
      <fieldset>
        <legend>Show</legend>
        <div className="pick">
          {([["all", "Everything"], ["expense", "Spending"], ["income", "Income"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={draft.type === value} onClick={() => setDraft({ ...draft, type: value })}>{label}</button>
          ))}
        </div>
      </fieldset>
      {categories.length ? (
        <fieldset>
          <legend>Category</legend>
          <div className="pick">
            {categories.map((category) => {
              const look = categoryLook(category);
              return <button key={category} type="button" className="with-tile" aria-pressed={draft.categories.includes(category)} onClick={() => setDraft({ ...draft, categories: toggle(draft.categories, category) })}><span className="tile" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>{category}</button>;
            })}
          </div>
        </fieldset>
      ) : null}
      {methods.length > 1 ? (
        <fieldset>
          <legend>Paid with</legend>
          <div className="pick">
            {methods.map((item) => <button key={item} type="button" aria-pressed={draft.paid.includes(item)} onClick={() => setDraft({ ...draft, paid: toggle(draft.paid, item) })}>{item}</button>)}
          </div>
        </fieldset>
      ) : null}
      <button type="button" className="btn" onClick={() => onApply(draft)}>{count === null ? "Show payments" : count === 1 ? "Show 1 payment" : `Show ${count} payments`}</button>
    </Sheet>
  );
}

function Page({ label, children }: { label: string; children: ReactNode }) {
  return <div className="page" role="dialog" aria-modal="true" aria-label={label}><div className="page-inner">{children}</div></div>;
}

function Detail({ row, today, onClose, onEdit, onDeleted }: { row: LedgerRow; today: string; onClose: () => void; onEdit: () => void; onDeleted: () => void }) {
  const look = categoryLook(row.category, row.type);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canEdit = editable(row);
  const remove = async () => {
    setBusy(true);
    setError("");
    const response = await fetch("/api/transactions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: row.id }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && body?.ok) onDeleted();
    else setError(body?.text || "That payment could not be deleted.");
  };
  const lines: [string, ReactNode][] = [
    ["Category", <><span className="mini" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>{row.category}</>],
    ["Paid with", method(row)],
    ["When", dayName(row.date, today)],
    ["Name", row.description || row.category],
  ];
  return (
    <Page label={row.description || row.category}>
      <div className="top">
        <button type="button" className="round" aria-label="Back" onClick={onClose}><Icon name="caret-left" /></button>
        {canEdit ? <button type="button" className="pill" onClick={onEdit}>Edit</button> : null}
      </div>
      <div className="hero">
        <span className="big-tile" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
        <h2>{row.description || row.category}</h2>
        <p className={`amount${row.type === "income" ? " in" : ""}`}>{signed(row)}</p>
        <p className="when">{dayName(row.date, today)}</p>
      </div>
      <ul className="card list">
        {lines.map(([label, value]) => (
          <li key={label}>
            {canEdit ? <button type="button" onClick={onEdit}><span>{label}</span><em>{value}</em><Icon name="caret-right" /></button> : <div><span>{label}</span><em>{value}</em></div>}
          </li>
        ))}
      </ul>
      <div className="grow" />
      {error ? <p className="problem" role="alert">{error}</p> : null}
      {canEdit ? (
        confirm ? (
          <div className="confirm">
            <button type="button" className="btn danger" disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete for good"}</button>
            <button type="button" className="btn quiet" disabled={busy} onClick={() => setConfirm(false)}>Keep it</button>
          </div>
        ) : <button type="button" className="btn outline-danger" onClick={() => setConfirm(true)}>Delete payment</button>
      ) : null}
    </Page>
  );
}

function Edit({ row, today, categories, methods, onClose, onSaved }: { row: LedgerRow; today: string; categories: string[]; methods: string[]; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState(row.type);
  const [amount, setAmount] = useState((row.minor / 100).toFixed(2));
  const [description, setDescription] = useState(row.description);
  const [category, setCategory] = useState(row.category);
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(row.date);
  const [paid, setPaid] = useState(method(row));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = useMemo(() => [...new Set([row.category, ...categories])], [categories, row.category]);
  const ways = useMemo(() => [...new Set([method(row), ...methods])], [methods, row]);

  const save = async () => {
    const changes: Record<string, string> = {};
    const cleanAmount = amount.replace(/,/g, "").trim();
    if (type !== row.type) changes.transactionType = type;
    if (Math.round(Number(cleanAmount) * 100) !== row.minor) changes.amount = cleanAmount;
    if (description.trim() && description.trim() !== row.description) changes.description = description.trim();
    if (category.trim() && (category.trim() !== row.category || changes.transactionType)) changes.category = category.trim();
    if (date !== row.date) changes.date = date;
    if (paid.trim() && paid.trim() !== method(row)) changes.paymentMethod = paid.trim();
    if (!Object.keys(changes).length) { onClose(); return; }
    setBusy(true);
    setError("");
    const response = await fetch("/api/transactions", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: row.id, changes }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && body?.ok) onSaved();
    else setError(body?.text || "That change could not be saved.");
  };

  return (
    <Page label="Edit payment">
      <div className="top start">
        <button type="button" className="round big" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        <h2>Edit payment</h2>
      </div>
      <div className="segment" role="group" aria-label="Spent or received">
        <button type="button" aria-pressed={type === "expense"} onClick={() => setType("expense")}>Spent</button>
        <button type="button" aria-pressed={type === "income"} onClick={() => setType("income")}>Received</button>
      </div>
      <label className="amount-input">
        <span>{row.currency}</span>
        <input inputMode="decimal" aria-label="Amount" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>
      <label className="field-block">
        <span>What was it?</span>
        <input value={description} maxLength={200} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <fieldset className="field-block">
        <legend>Category</legend>
        <div className="pick">
          {choices.map((item) => {
            const look = categoryLook(item, type);
            return <button key={item} type="button" className="with-tile" aria-pressed={!adding && category === item} onClick={() => { setAdding(false); setCategory(item); }}><span className="tile" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>{item}</button>;
          })}
          <button type="button" className="new" aria-pressed={adding} onClick={() => { setAdding(true); setCategory(""); }}><Icon name="plus" />New</button>
        </div>
        {adding ? <input className="new-name" autoFocus aria-label="New category" maxLength={40} value={category} onChange={(event) => setCategory(event.target.value)} /> : null}
      </fieldset>
      <div className="pair">
        <label className="field-block">
          <span>When</span>
          <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className="field-block">
          <span>Paid with</span>
          <select value={paid} onChange={(event) => setPaid(event.target.value)}>
            {ways.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <div className="grow" />
      {error ? <p className="problem" role="alert">{error}</p> : null}
      <button type="button" className="btn" disabled={busy || (adding && !category.trim())} onClick={() => void save()}>{busy ? "Saving…" : "Save changes"}</button>
    </Page>
  );
}
