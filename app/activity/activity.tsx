"use client";

import { takeSaved, type JustSaved } from "@/lib/web/just-saved";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";

import { REMOVE_NOTE, removeQuestion } from "@/lib/finance/remove-copy";
import { ADD_FROM_ACTIVITY, AddPayment, PaymentForm, type PaymentChanges, type PaymentStart } from "@/app/components/add-payment";
import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { useCategoryLook } from "@/app/components/category-catalog";
import { toneStyle, type CategoryLook } from "@/app/components/category-look";
import { announceLedgerChange } from "@/app/components/ledger-events";
import { brief, dayName, money, shortDate, signed, wholeBrief } from "@/app/components/money-format";
import { Page, Sheet } from "@/app/components/form-kit";
import { NoPaymentsArt } from "@/app/components/no-payments-art";
import { BusyLabel, Spinner } from "@/app/components/status";
import { Icon } from "@/app/onboarding/parts";
import { dayNet, type ActivityRow, type LedgerRow } from "@/lib/finance/analytics";
import { isPutAside } from "@/lib/finance/categories";
import type { ActivityShow } from "@/lib/web/activity-handoff";
import type { OverviewTransactionPage } from "@/lib/web/overview-transactions";
import { useSearchApi } from "./search-api";
import { askHref, LoggedToast, SavedToast, LogOption, matchCount, useSearchLog } from "./search-log";
import "./activity.css";

type Query = { type: ActivityShow; categories: string[]; paid: string[]; search: string };
type List = { rows: ActivityRow[]; total: number; nextCursor: string | null };
/** One month's money in and out, in minor units, keyed "YYYY-MM". */
export type ActivityMonth = { month: string; income: number; spent: number; aside?: number };
/** Spending by category for each month, biggest first, keyed "YYYY-MM". */
export type ActivityWhere = Record<string, { category: string; minor: number }[]>;

const EMPTY: Query = { type: "all", categories: [], paid: [], search: "" };
/** The kinds of payment the Show chips narrow to, after All. */
const SHOWN = [["expense", "Spending"], ["aside", "Savings & investments"], ["income", "Income"], ["transfer", "Between your accounts"]] as const satisfies readonly (readonly [ActivityShow, string])[];
/** Payments logged here have a transaction id; bank and accounting rows are edited elsewhere. */
const editable = (row: ActivityRow): row is LedgerRow => row.type !== "transfer" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id);
const method = (row: ActivityRow) => row.paymentMethod.trim() || "Manual / cash";
/** Money moved between the person's own accounts: the purple tile with Chat's "Money moved" transfer icon. */
const TRANSFER_LOOK: CategoryLook = { tone: "invest", icon: "transfer" };
const BETWEEN_ACCOUNTS = "Between accounts transfer";
const lookOf = (categoryLook: ReturnType<typeof useCategoryLook>, row: ActivityRow) => row.type === "transfer" ? TRANSFER_LOOK : categoryLook(row.category, row.type);
/** Income is green; a transfer is grey, as it's neither money in nor out. */
/** Money in is green, money out red, a move between their own accounts blue; money put aside stays plain. */
const amountClass = (base: string, row: ActivityRow) => `${base}${row.type === "income" ? " in" : row.type === "transfer" ? " moved" : isPutAside(row) ? "" : " out"}`;

/** A payment row as it reads after a saved edit, so the list changes before it reloads. */
export function editedRow(row: LedgerRow, changes: { transactionType?: string; amount: string; description?: string; category?: string; date?: string; paymentMethod?: string }): LedgerRow {
  const minor = Math.round(Number(changes.amount.replace(/,/g, "")) * 100);
  return {
    ...row,
    type: changes.transactionType === "income" || changes.transactionType === "expense" ? changes.transactionType : row.type,
    minor,
    amount: (minor / 100).toFixed(2),
    description: changes.description ?? row.description,
    category: changes.category ?? row.category,
    date: changes.date ?? row.date,
    paymentMethod: changes.paymentMethod ?? row.paymentMethod,
  };
}
/** Money put aside or moved between their own accounts carries no sign, as on Home: it isn't money spent. */
const signedRow = (row: ActivityRow) => isPutAside(row) || row.type === "transfer" ? money(row.minor, row.currency) : signed(row.type === "income" ? "+" : "−", money(row.minor, row.currency));

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1];
const shiftMonth = (month: string, by: number) => {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Wider screens get the web layout's popovers, side panel and dialog; phones keep their sheets and pages. */
const WEB = "(min-width: 761px)";
function useWeb(): boolean {
  return useSyncExternalStore(
    (change) => { const query = window.matchMedia(WEB); query.addEventListener("change", change); return () => query.removeEventListener("change", change); },
    () => window.matchMedia(WEB).matches,
    () => false,
  );
}

/** Closes a popover when someone presses Escape or clicks anywhere outside it (and outside the button that opens it). */
function useDismiss(open: boolean, inside: RefObject<HTMLElement | null>[], onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (event: MouseEvent) => { if (!inside.some((ref) => ref.current?.contains(event.target as Node))) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open, inside, onClose]);
}

function params(query: Query, cursor: string | null): string {
  const out = new URLSearchParams({ range: "all", tx_q: query.search.trim(), tx_type: query.type, tx_category: "all", tx_sort: "date-desc" });
  if (query.categories.length) out.set("tx_cats", JSON.stringify(query.categories));
  if (query.paid.length) out.set("tx_paid", JSON.stringify(query.paid));
  if (cursor) out.set("cursor", cursor);
  return out.toString();
}

/** Payments for a query, from whatever search talks to (the live API, or the design preview's). */
function usePages() {
  const api = useSearchApi();
  return useCallback((query: Query, cursor: string | null): Promise<OverviewTransactionPage> => api.page(params(query, cursor)), [api]);
}

/** How long "Saved" stays on screen. */
const SAVED_NOTE_MS = 6_000;
/** "Saved · Lunch · GHS 15.00". */
export const savedLine = (saved: Pick<JustSaved, "item" | "amount" | "currency">) => `Saved · ${saved.item} · ${money(Math.round(Number(saved.amount) * 100), saved.currency)}`;

export function ActivityScreen({ currency, today, month, months = [], where = {}, firstPage, openId = null }: { currency: string; today: string; month: { income: number; spent: number }; months?: ActivityMonth[]; where?: ActivityWhere; firstPage: OverviewTransactionPage; openId?: string | null }) {
  const router = useRouter();
  const web = useWeb();
  const thisMonth = today.slice(0, 7);
  const [shownMonth, setShownMonth] = useState(thisMonth);
  const firstMonth = months.find((item) => item.income || item.spent || item.aside)?.month ?? thisMonth;
  const [query, setQuery] = useState<Query>(EMPTY);
  const [list, setList] = useState<List>({ rows: firstPage.rows, total: firstPage.total, nextCursor: firstPage.nextCursor });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [open, setOpen] = useState<ActivityRow | null>(() => firstPage.rows.find((row) => row.id === openId) ?? null);
  // The page stays alive between visits, so a later notification tap opens its own payment.
  const [openedFor, setOpenedFor] = useState(openId);
  if (openId !== openedFor) {
    setOpenedFor(openId);
    if (openId) setOpen(firstPage.rows.find((row) => row.id === openId) ?? null);
  }
  const [editing, setEditing] = useState<LedgerRow | null>(null);
  const categories = useMemo(() => firstPage.categories, [firstPage.categories]);
  const methods = useMemo(() => firstPage.methods ?? [], [firstPage.methods]);
  const request = useRef(0);
  const shown = useRef(query);
  const fetchPage = usePages();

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
  }, [fetchPage]);

  // Filters apply at once; typing waits a moment so each key isn't a request.
  useEffect(() => {
    if (query === shown.current) return;
    const timer = window.setTimeout(() => { shown.current = query; void reload(query); }, query.search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query, reload]);

  // Next keeps this page alive while another tab is open, so coming back brings newer records as a new
  // firstPage while the list above stays as it was. The plain list takes firstPage; any other is fetched again.
  const listed = useRef(firstPage.version);
  useEffect(() => {
    if (listed.current === firstPage.version) return;
    listed.current = firstPage.version;
    const plain = shown.current.type === "all" && !shown.current.search && !shown.current.categories.length && !shown.current.paid.length;
    if (!plain) { void reload(shown.current); return; }
    request.current += 1;
    setBusy(false);
    setList({ rows: firstPage.rows, total: firstPage.total, nextCursor: firstPage.nextCursor });
  }, [firstPage, reload]);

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
  }, [busy, list.nextCursor, query, reload, fetchPage]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !list.nextCursor) return;
    const watcher = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void more(); }, { rootMargin: "400px" });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [list.nextCursor, more]);

  // Looking back at an older month on the web pages through until that month is fully loaded.
  const lastLoaded = list.rows.at(-1)?.date ?? "";
  useEffect(() => {
    if (shownMonth === thisMonth || !list.nextCursor || busy || lastLoaded < `${shownMonth}-01`) return;
    const timer = window.setTimeout(() => void more(), 0);
    return () => window.clearTimeout(timer);
  }, [shownMonth, thisMonth, list.nextCursor, busy, lastLoaded, more]);

  const filterButton = useRef<HTMLButtonElement>(null);
  const closeFilters = useCallback(() => setFiltering(false), []);

  // A save or change made by hand is said once, here, where the payment now shows.
  const [savedNote, setSavedNote] = useState("");
  useEffect(() => {
    // Read once the page is showing: the browser's storage isn't there while the server draws it.
    const timer = window.setTimeout(() => {
      const saved = takeSaved(window.sessionStorage);
      if (saved) setSavedNote(savedLine(saved));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!savedNote) return;
    const timer = window.setTimeout(() => setSavedNote(""), SAVED_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [savedNote]);

  const changed = useCallback((edited?: LedgerRow) => {
    setOpen(null);
    setEditing(null);
    if (edited) setSavedNote("Changes saved");
    // An edit shows at once; the reload below then brings totals and order up to date.
    if (edited) setList((current) => ({ ...current, rows: current.rows.map((row) => (row.id === edited.id ? edited : row)) }));
    void reload(query);
    router.refresh();
  }, [query, reload, router]);

  // A payment saved or undone from search: bring the list and the month's totals up to date.
  const refresh = useCallback(() => { void reload(shown.current); router.refresh(); }, [reload, router]);
  const phoneLog = useSearchLog(searching ? query.search : "", refresh, currency);
  const toast = phoneLog.logged ? <LoggedToast logged={phoneLog.logged} onUndo={() => void phoneLog.undo()} /> : savedNote ? <SavedToast text={savedNote} /> : null;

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
          log={phoneLog.payment ? <LogOption payment={phoneLog.payment} saving={phoneLog.saving} onLog={async () => {
            // Saved: back to the list, where the new payment now shows.
            if (await phoneLog.log()) { setSearching(false); setQuery((current) => ({ ...current, search: "" })); }
          }} /> : null}
          problem={phoneLog.problem}
        />
        <div ref={sentinel} />
        {toast}
        {open ? <Detail row={open} today={today} web={false} onClose={() => setOpen(null)} onEdit={setEditing} onDeleted={() => changed()} /> : null}
        {editing ? <Edit row={editing} today={today} categories={categories} methods={methods} onClose={() => setEditing(null)} onSaved={changed} /> : null}
      </div>
    );
  }

  const shownRows = list.rows.filter((row) => row.date.startsWith(shownMonth));
  const shownTotals = shownMonth === thisMonth ? month : months.find((item) => item.month === shownMonth) ?? { income: 0, spent: 0 };
  const filters = filtering ? (
    <Filters
      query={query}
      categories={categories}
      methods={methods}
      popover={web}
      anchor={filterButton}
      onClose={closeFilters}
      onApply={(next) => { setQuery(next); setFiltering(false); }}
    />
  ) : null;

  return (
    <div className="alfred-activity">
      <div className="page-head w-only">
        <MonthSwitch month={shownMonth} first={firstMonth} last={thisMonth} onChange={setShownMonth} />
      </div>

      <div className="toolbar">
        <div className="search-row">
          <button type="button" className="field m-only" onClick={() => setSearching(true)}>
            <Icon name="magnifying-glass" />
            <span>Search payments or ask Alfred</span>
          </button>
          <WebSearch currency={currency} query={query} today={today} onOpen={setOpen} onChanged={refresh} />
          <button ref={filterButton} type="button" className={`round${filtered ? " on" : ""}${filtering && web ? " open" : ""}`} aria-label="Filters" aria-expanded={web ? filtering : undefined} onClick={() => setFiltering((current) => !(web && current))}><Icon name="sliders" /></button>
        </div>

        <div className="chips" role="group" aria-label="Show">
          {([["all", "All"], ...SHOWN] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={query.type === value} onClick={() => setQuery((current) => ({ ...current, type: value }))}>{label}</button>
          ))}
        </div>
        {web ? filters : null}
      </div>

      {nothingYet ? null : (
        <div className="month" aria-label="This month">
          <div><span className="label"><i className="up"><Icon name="caret-up" /></i>In</span><b className="in">{signed("+", `${currency} ${wholeBrief(month.income)}`)}</b></div>
          <div><span className="label"><i className="down"><Icon name="caret-down" /></i>Out</span><b className="out">{signed("−", `${currency} ${wholeBrief(month.spent)}`)}</b></div>
        </div>
      )}

      {error ? <p className="problem" role="alert">{error} <button type="button" onClick={() => void reload(query)}>Try again</button></p> : null}

      {nothingYet ? (
        <section className="empty" aria-labelledby="activity-empty">
          <NoPaymentsArt />
          <h2 id="activity-empty">No payments yet</h2>
          <Link href={ADD_FROM_ACTIVITY} className="btn">Tell Alfred</Link>
        </section>
      ) : (
        <>
          {list.total === 0 && !busy ? (
            <section className="empty small m-only" aria-labelledby="activity-none">
              <h2 id="activity-none">Nothing matches</h2>
              <button type="button" className="btn quiet" onClick={() => setQuery(EMPTY)}>Clear filters</button>
            </section>
          ) : (
            <div className="days m-only"><Days rows={list.rows} today={today} currency={currency} onOpen={setOpen} /></div>
          )}
          <div className="columns w-only">
            <section className="payments" aria-labelledby="activity-month">
              <div className="section-head">
                <h2 id="activity-month">{monthName(shownMonth)}</h2>
                <a href="/api/export" download>Download<Icon name="caret-right" /></a>
              </div>
              {shownRows.length ? (
                <Table rows={shownRows} today={today} currency={currency} onOpen={setOpen} />
              ) : busy ? null : (
                <div className="none">
                  <h3>Nothing matches</h3>
                  {query.type !== "all" || filtered ? <button type="button" className="btn quiet" onClick={() => setQuery(EMPTY)}>Clear filters</button> : null}
                </div>
              )}
            </section>
            <Side month={shownMonth} current={shownMonth === thisMonth} totals={shownTotals} where={where[shownMonth] ?? []} currency={currency} />
          </div>
        </>
      )}

      <div ref={sentinel} className="sentinel" aria-hidden="true" />
      {busy && list.rows.length ? <p className="loading" role="status">Loading…</p> : null}

      {nothingYet ? null : <AddPayment href={ADD_FROM_ACTIVITY} />}

      {web ? null : filters}
      {toast}
      {open && !(web && editing) ? <Detail row={open} today={today} web={web} onClose={() => setOpen(null)} onEdit={setEditing} onDeleted={() => changed()} /> : null}
      {editing ? <Edit row={editing} today={today} categories={categories} methods={methods} onClose={() => setEditing(null)} onSaved={changed} /> : null}
    </div>
  );
}

function MonthSwitch({ month, first, last, onChange }: { month: string; first: string; last: string; onChange: (month: string) => void }) {
  return (
    <div className="month-switch" role="group" aria-label="Month">
      <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => onChange(shiftMonth(month, -1))}><Icon name="caret-left" /></button>
      <span>{monthName(month)} {month.slice(0, 4)}</span>
      <button type="button" aria-label="Next month" disabled={month >= last} onClick={() => onChange(shiftMonth(month, 1))}><Icon name="caret-right" /></button>
    </div>
  );
}

function groupDays(rows: ActivityRow[]) {
  const days: { date: string; rows: ActivityRow[] }[] = [];
  for (const row of rows) {
    const last = days.at(-1);
    const day = last?.date === row.date ? last : (days.push({ date: row.date, rows: [] }), days.at(-1)!);
    day.rows.push(row);
  }
  return days.map((day) => ({ ...day, net: dayNet(day.rows) }));
}

/** The web table: one card, a header row, then each day's payments under its date. */
function Table({ rows, today, currency, onOpen }: { rows: ActivityRow[]; today: string; currency: string; onOpen: (row: ActivityRow) => void }) {
  const categoryLook = useCategoryLook();
  return (
    <div className="table">
      <div className="thead" aria-hidden="true"><span className="c-what">Transaction</span><span className="c-cat">Category</span><span className="c-date">Date</span><span className="c-amt">Amount</span></div>
      {groupDays(rows).map((day) => {
        const name = dayName(day.date, today);
        return (
          <section key={day.date} aria-label={name}>
            <header><h3>{name === "Today" || name === "Yesterday" ? `${name} · ${shortDate(day.date)}` : name}</h3><span>Total {signed(day.net >= 0 ? "+" : "−", brief(Math.abs(day.net), currency))}</span></header>
            <ul>
              {day.rows.map((row) => {
                const look = lookOf(categoryLook, row);
                return (
                  <li key={row.id}>
                    <button type="button" className="trow" onClick={() => onOpen(row)}>
                      <span className="c-what"><span className="badge-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span><b>{row.description || row.category}</b></span>
                      <span className="c-cat">{row.type === "transfer" ? BETWEEN_ACCOUNTS : row.category}</span>
                      <span className="c-date">{shortDate(row.date)}</span>
                      <span className={amountClass("c-amt", row)}>{isPutAside(row) ? <span className="not-spending">Not spending</span> : null}{signedRow(row)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** The web side panel: the month's money in and out, and where the spending went. */
function Side({ month, current, totals, where, currency }: { month: string; current: boolean; totals: { income: number; spent: number }; where: { category: string; minor: number }[]; currency: string }) {
  const categoryLook = useCategoryLook();
  const top = where.slice(0, 5).map((item) => ({ ...item, tone: categoryLook(item.category).tone }));
  const rest = where.slice(5).reduce((sum, item) => sum + item.minor, 0);
  const bars = rest > 0 ? [...top, { category: "Everything else", minor: rest, tone: "other" as const }] : top;
  const biggest = Math.max(1, ...bars.map((item) => item.minor));
  return (
    <aside className="side">
      <section className="card in-out" aria-label={`${monthName(month)} money in and out`}>
        <p>{current ? `${monthName(month)} so far` : monthName(month)}</p>
        <div><i className="up"><Icon name="caret-up" /></i><span><small>Money in</small><b className="in">{signed("+", brief(totals.income, currency))}</b></span></div>
        <div><i className="down"><Icon name="caret-down" /></i><span><small>Money out</small><b className="out">{signed("−", brief(totals.spent, currency))}</b></span></div>
      </section>
      {bars.length ? (
        <section className="card where" aria-labelledby="activity-where">
          <h3 id="activity-where">Where it went</h3>
          {bars.map((item) => (
            <div key={item.category} className="bar" style={toneStyle(item.tone) as CSSProperties}>
              <span><span>{item.category}</span><b>{brief(item.minor, currency)}</b></span>
              <i><b style={{ width: `${(item.minor / biggest) * 100}%` }} /></i>
            </div>
          ))}
        </section>
      ) : null}
    </aside>
  );
}

function Days({ rows, today, currency, onOpen }: { rows: ActivityRow[]; today: string; currency: string; onOpen: (row: ActivityRow) => void }) {
  const days = groupDays(rows);
  return (
    <>
      {days.map((day) => {
        const name = dayName(day.date, today);
        return (
          <section key={day.date} className="day" aria-label={name}>
            <header>
              <h2>{name}</h2>
              {name === "Today" || name === "Yesterday" ? <span className="date">{shortDate(day.date)}</span> : null}
              <span className="net">Total {signed(day.net >= 0 ? "+" : "−", brief(Math.abs(day.net), currency))}</span>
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

function Row({ row, sub, onOpen, title }: { row: ActivityRow; sub: string; onOpen: (row: ActivityRow) => void; title?: ReactNode }) {
  const categoryLook = useCategoryLook();
  const look = lookOf(categoryLook, row);
  return (
    <button type="button" className="row" onClick={() => onOpen(row)}>
      <span className="badge-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
      <span className="what"><b>{title ?? (row.description || row.category)}</b><small>{row.type === "transfer" ? BETWEEN_ACCOUNTS : sub}</small></span>
      {isPutAside(row)
        ? <span className="amt saved">{signedRow(row)}<small>Not spending</small></span>
        : <span className={amountClass("amt", row)}>{signedRow(row)}</span>}
    </button>
  );
}

function Highlight({ text, term }: { text: string; term: string }) {
  const at = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + term.length)}</mark>{text.slice(at + term.length)}</>;
}

function SearchView({ query, list, busy, today, onSearch, onCancel, onOpen, log, problem }: { query: Query; list: List; busy: boolean; today: string; onSearch: (value: string) => void; onCancel: () => void; onOpen: (row: ActivityRow) => void; log: ReactNode; problem: string }) {
  const term = query.search.trim();
  const total = dayNet(list.rows);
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
          {log}
          {problem ? <p className="problem" role="alert">{problem}</p> : null}
          <div className="summary">
            <h2>{busy && !list.rows.length ? <Searching /> : matchCount(list.total)}</h2>
            {!list.nextCursor && list.rows.length ? <span>{signed(total >= 0 ? "+" : "−", money(Math.abs(total), currency))}</span> : null}
          </div>
          {list.rows.length ? (
            <ul className="card results">
              {list.rows.map((row) => (
                <li key={row.id}><Row row={row} sub={`${row.category} · ${dayName(row.date, today)}`} onOpen={onOpen} title={<Highlight text={row.description || row.category} term={term} />} /></li>
              ))}
            </ul>
          ) : null}
          <Link className="ask" href={askHref(query.search)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture of Alfred */}
            <img src="/alfred.png" alt="" />
            <span>Ask Alfred about &quot;{term}&quot;</span>
            <Icon name="caret-right" />
          </Link>
        </>
      ) : null}
    </>
  );
}

/** The web search: type in the bar and matches drop down under it, leaving the list behind as it was. */
function WebSearch({ query, today, currency, onOpen, onChanged }: { query: Query; today: string; currency: string; onOpen: (row: ActivityRow) => void; onChanged: () => void }) {
  const categoryLook = useCategoryLook();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ term: string; list: List } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fetchPage = usePages();
  const inside = useMemo(() => [box], []);
  const close = useCallback(() => setOpen(false), []);
  const term = text.trim();
  const logging = useSearchLog(text, onChanged, currency);
  useDismiss(open && Boolean(term), inside, close);
  useEffect(() => {
    if (!term) return;
    let live = true;
    const timer = window.setTimeout(() => {
      fetchPage({ ...query, search: term }, null).then((page) => { if (live) setFound({ term, list: { rows: page.rows, total: page.total, nextCursor: page.nextCursor } }); }, () => { if (live) setFound(null); });
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [term, query, fetchPage]);
  const list = found?.term === term ? found.list : null;
  const net = list ? dayNet(list.rows) : 0;
  return (
    <div ref={box} className="web-search w-only">
      <label className={`field${text ? " live" : ""}`}>
        <Icon name="magnifying-glass" />
        <input type="search" enterKeyHint="search" aria-label="Search payments" placeholder="Search payments or ask Alfred" value={text} onFocus={() => setOpen(true)} onChange={(event) => { setText(event.target.value); setOpen(true); }} />
      </label>
      {open && term ? (
        <div className="results-pop" role="dialog" aria-label="Search results">
          {logging.payment ? <LogOption payment={logging.payment} saving={logging.saving} onLog={async () => {
            if (await logging.log()) { setText(""); setOpen(false); }
          }} /> : null}
          {logging.problem ? <p className="problem" role="alert">{logging.problem}</p> : null}
          <div className="summary">
            <h2>{list ? matchCount(list.total) : <Searching />}</h2>
            {list && !list.nextCursor && list.rows.length ? <span>{signed(net >= 0 ? "+" : "−", money(Math.abs(net), list.rows[0].currency))}</span> : null}
          </div>
          {list?.rows.length ? (
            <ul>
              {list.rows.map((row) => {
                const look = lookOf(categoryLook, row);
                return (
                  <li key={row.id}>
                    <button type="button" className="hit" onClick={() => { setOpen(false); onOpen(row); }}>
                      <span className="tile" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
                      <span className="what"><b><Highlight text={row.description || row.category} term={term} /></b><small>{row.type === "transfer" ? BETWEEN_ACCOUNTS : `${row.category} · ${dayName(row.date, today)}`}</small></span>
                      {isPutAside(row) ? <span className="amt saved">{signedRow(row)}<small>Not spending</small></span> : <span className={amountClass("amt", row)}>{signedRow(row)}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <Link className="ask" href={askHref(text)}>
            <AlfredAvatar sizeClass="size-8" sizes="32px" />
            <span>Ask Alfred about &quot;{term}&quot;</span>
            <Icon name="caret-right" />
          </Link>
        </div>
      ) : null}
      {logging.logged ? <LoggedToast logged={logging.logged} onUndo={() => void logging.undo()} /> : null}
    </div>
  );
}

function Filters({ query, categories, methods, popover, anchor, onClose, onApply }: { query: Query; categories: string[]; methods: string[]; popover: boolean; anchor: RefObject<HTMLButtonElement | null>; onClose: () => void; onApply: (query: Query) => void }) {
  const categoryLook = useCategoryLook();
  const box = useRef<HTMLDivElement>(null);
  const inside = useMemo(() => [box, anchor], [anchor]);
  useDismiss(popover, inside, onClose);
  const [draft, setDraft] = useState<Query>(query);
  const [count, setCount] = useState<number | null>(null);
  const fetchPage = usePages();
  useEffect(() => {
    let live = true;
    fetchPage(draft, null).then((page) => { if (live) setCount(page.total); }, () => { if (live) setCount(null); });
    return () => { live = false; };
  }, [draft, fetchPage]);
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  const content = (
    <>
      <div className="sheet-title"><h2>Filters</h2><button type="button" onClick={() => setDraft({ ...EMPTY, search: draft.search })}>Clear</button></div>
      <fieldset>
        <legend>Show</legend>
        <div className="pick">
          {([["all", "Everything"], ...SHOWN] as const).map(([value, label]) => (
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
    </>
  );
  // On the web the filters drop down from their button; phones keep the bottom sheet.
  if (popover) return <div ref={box} className="popover filters" role="dialog" aria-label="Filters">{content}</div>;
  return <Sheet label="Filters" onClose={onClose}>{content}</Sheet>;
}

/** Where the match count goes, while the search runs: a spinner, said in words to screen readers. */
function Searching() {
  return <><Spinner /><span className="sr-only">Searching…</span></>;
}

/** Asking before a payment is removed, in the same words chat uses. */
export function RemoveChoice({ name, busy, onRemove, onKeep }: { name: string; busy: boolean; onRemove: () => void; onKeep: () => void }) {
  return (
    <div className="confirm" role="group" aria-label={removeQuestion(name)}>
      <p className="remove-note">{REMOVE_NOTE}</p>
      <button type="button" className="btn danger" disabled={busy} aria-busy={busy} onClick={onRemove}><BusyLabel busy={busy}>Remove</BusyLabel></button>
      <button type="button" className="btn quiet" disabled={busy} onClick={onKeep}>Keep it</button>
    </div>
  );
}

/** Logged payments open to edit; bank, accounting and transfer rows open read-only. */
export function Detail({ row, today, web, onClose, onEdit, onDeleted }: { row: ActivityRow; today: string; web: boolean; onClose: () => void; onEdit: (row: LedgerRow) => void; onDeleted: () => void }) {
  const categoryLook = useCategoryLook();
  const look = lookOf(categoryLook, row);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canEdit = editable(row);
  // Only an entry logged from a bank or MoMo text can be marked Between my accounts.
  const [movable, setMovable] = useState(false);
  useEffect(() => {
    if (!canEdit) return;
    let live = true;
    void fetch(`/api/bank/between?transactionId=${encodeURIComponent(row.id)}`).then((response) => response.json()).then((body: { movable?: boolean }) => { if (live) setMovable(Boolean(body.movable)); }).catch(() => undefined);
    return () => { live = false; };
  }, [canEdit, row.id]);
  const moveBetween = async () => {
    setBusy(true);
    setError("");
    const response = await fetch("/api/bank/between", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: row.id }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && body?.ok) { announceLedgerChange(); onDeleted(); }
    else setError(body?.text || "That payment couldn’t be moved.");
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    const response = await fetch("/api/transactions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: row.id }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && body?.ok) { announceLedgerChange(); onDeleted(); }
    else setError(body?.text || "That payment couldn’t be removed.");
  };
  const lines: [string, ReactNode][] = row.type === "transfer" ? [
    ["From", row.from],
    ["To", row.to],
    ["When", dayName(row.date, today)],
  ] : [
    ["Category", <><span className="mini" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>{row.category}</>],
    ["Paid with", method(row)],
    ["When", dayName(row.date, today)],
    ["Name", row.description || row.category],
  ];
  return (
    // On the web a click beside the panel closes it; on a phone it fills the screen, so only Back and Escape do.
    <Page label={row.description || row.category} className="drawer" onClose={web ? onClose : undefined} onEscape={onClose}>
      <div className="top">
        <h2 className="w-only">{row.type === "transfer" ? "Transfer" : "Payment"}</h2>
        <button type="button" className="round m-only" aria-label="Back" onClick={onClose}><Icon name="caret-left" /></button>
        {canEdit ? <button type="button" className="pill" onClick={() => onEdit(row)}>Edit</button> : null}
        <button type="button" className="round close w-only" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="hero">
        <span className="big-tile" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
        <h2>{row.description || row.category}</h2>
        <p className={amountClass("amount", row)}>{signedRow(row)}</p>
        {isPutAside(row) ? <span className="not-spending">Not spending</span> : null}
        <p className="when">{dayName(row.date, today)}</p>
      </div>
      <ul className="card list">
        {lines.map(([label, value]) => (
          <li key={label}>
            {canEdit ? <button type="button" onClick={() => onEdit(row)}><span>{label}</span><em>{value}</em><Icon name="caret-right" /></button> : <div><span>{label}</span><em>{value}</em></div>}
          </li>
        ))}
      </ul>
      <div className="grow" />
      {error ? <p className="problem" role="alert">{error}</p> : null}
      {movable && !confirm ? <button type="button" className="btn outline" disabled={busy} aria-busy={busy} onClick={() => void moveBetween()}><BusyLabel busy={busy}>Between my accounts</BusyLabel></button> : null}
      {canEdit ? (
        confirm ? (
          <RemoveChoice name={row.description || row.category} busy={busy} onRemove={() => void remove()} onKeep={() => setConfirm(false)} />
        ) : <button type="button" className="btn outline-danger" onClick={() => setConfirm(true)}>Remove payment</button>
      ) : null}
    </Page>
  );
}

/** Editing uses the same form as adding a payment, filled in with this one. */
function Edit({ row, today, categories, methods, onClose, onSaved }: { row: LedgerRow; today: string; categories: string[]; methods: string[]; onClose: () => void; onSaved: (edited: LedgerRow) => void }) {
  const start: PaymentStart = { transactionId: row.id, type: row.type === "income" ? "income" : "expense", amount: (row.minor / 100).toFixed(2), description: row.description, category: row.category, date: row.date, paid: method(row) };
  return (
    <div className="alfred-add">
      <PaymentForm currency={row.currency} today={today} used={categories} methods={methods} editing={start} onClose={onClose} onSaved={(changes: PaymentChanges = {}) => onSaved(editedRow(row, { ...changes, amount: changes.amount ?? row.amount }))} />
    </div>
  );
}
