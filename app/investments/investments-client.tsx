"use client";

import Link from "next/link";
import { createContext, useContext, useState, type CSSProperties, type FormEvent } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { Page, Sheet } from "@/app/components/form-kit";
import { money as moneyMinor, plain, signed, whole } from "@/app/components/money-format";
import { MutationUnconfirmedError, requestMutationJson, requireMutationRecovery } from "@/app/components/mutation-request";
import { Icon } from "@/app/onboarding/parts";
import { formatMinor } from "@/lib/finance/money";
import type { IncludedAccountCash } from "@/lib/finance/accounting/cash-summary";
import { INVESTMENT_KINDS, KIND_LABELS, type InvestmentKind } from "@/lib/investments/kinds";
import type { PutInMonth } from "@/lib/investments/put-in-history";
import { trackedAssets } from "@/lib/investments/tracked-assets";
import type { Contribution } from "@/lib/investments/store";
import type { InvestmentView, Portfolio } from "@/lib/investments/value";
import { historyIn, portfolioIn } from "@/lib/investments/shown-currency";
import { describe } from "./describe";
import "./investment-empty-state.css";
import "./invest.css";
import { accountsAreaOn } from "@/lib/web/accounts-area";

export type InvestmentsData = {
  portfolio: Portfolio;
  cash: IncludedAccountCash;
  timeZone?: string;
  contributions: (Contribution & { investment: string })[];
  /** What they'd put in by the end of each of the last six months, oldest first. */
  history?: PutInMonth[];
  thisMonthGhs?: number;
  today?: string;
  currency?: string;
  /** What one cedi is worth in their currency today; without it the totals stay in cedis. */
  perGhs?: number | null;
};

/** The currency the cedi totals are shown in. */
const Unit = createContext("GHS");

const money = (value: number, currency: string) => formatMinor(Math.round(value * 100), currency);
const cedis = (value: number, currency: string) => moneyMinor(Math.round(value * 100), currency);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const FIXED: InvestmentKind[] = ["tbill", "fixed_deposit", "bond"];
/** One colour per investment, in the design's order. */
const SWATCHES = ["var(--accent)", "var(--cat-invest)", "var(--cat-transport)", "var(--cat-groceries)", "var(--cat-eating)", "var(--cat-data)", "var(--cat-utilities)", "var(--cat-rent)"];
const swatch = (index: number) => ({ "--swatch": SWATCHES[index % SWATCHES.length] }) as CSSProperties;

/** "GH₵12,430" big with ".00" small, like a banking app's balance. */
function BigMoney({ value }: { value: number }) {
  const unit = useContext(Unit);
  const [wholePart, cents] = money(value, unit).split(".");
  return (
    <span className="tabular-nums">
      <span className="text-4xl font-semibold tracking-tight sm:text-5xl">{wholePart}</span>
      <span className="text-xl font-semibold text-muted">.{cents}</span>
    </span>
  );
}

function Gain({ gain, base }: { gain: number | null; base: number | null }) {
  const unit = useContext(Unit);
  if (gain === null || base === null || base <= 0) return <span className="text-muted">—</span>;
  const up = gain >= 0;
  return (
    <span className={`tabular-nums ${up ? "text-income" : "text-outgoing"}`}>
      {signed(up ? "+" : "−", money(Math.abs(gain), unit))} ({signed(up ? "+" : "−", `${Math.abs((gain / base) * 100).toFixed(1)}%`)})
    </span>
  );
}

/** Where a value came from and how fresh it is, in a few words. */
function provenance(item: InvestmentView): string {
  if (item.source === "prices") return `Closing prices, ${shortDate(item.asOf!)}`;
  if (item.source === "reported") return `You told Alfred, ${shortDate(item.asOf!)}`;
  if (item.source === "rate") return `Grown at ${item.investment.rate}% a year`;
  if (item.source === "invested") return "What you put in";
  return "No value yet";
}
function savedPortfolio(value: unknown): value is Portfolio {
  const object = (item: unknown): item is Record<string, unknown> => Boolean(item) && typeof item === "object";
  const number = (item: unknown) => typeof item === "number" && Number.isFinite(item);
  const nullableNumber = (item: unknown) => item === null || number(item);
  const nullableString = (item: unknown) => item === null || typeof item === "string";
  const date = (item: unknown) => typeof item === "string" && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(item) && Number.isFinite(Date.parse(item));
  if (!object(value) || !number(value.totalGhs) || ![value.investedGhs, value.gainGhs, value.usdGhs].every(nullableNumber)
    || !Array.isArray(value.unconverted) || !value.unconverted.every(item => typeof item === "string")
    || !Array.isArray(value.byKind) || !value.byKind.every(item => object(item) && INVESTMENT_KINDS.includes(item.kind as InvestmentKind) && typeof item.label === "string" && number(item.valueGhs))
    || !Array.isArray(value.items)) return false;
  return value.items.every(item => {
    if (!object(item) || !object(item.investment)) return false;
    const investment = item.investment;
    return ["id", "ownerId", "name", "provider", "currency", "investedBefore"].every(key => typeof investment[key] === "string")
      && INVESTMENT_KINDS.includes(investment.kind as InvestmentKind) && ["active", "closed"].includes(investment.status as string)
      && /^[A-Z]{3}$/.test(investment.currency as string)
      && ["principal", "startedOn", "maturesOn", "remindedAt", "payeeKey"].every(key => nullableString(investment[key])) && nullableNumber(investment.rate)
      && ["importCostBasisUnknown", "importNotificationsPaused"].every(key => investment[key] === undefined || typeof investment[key] === "boolean")
      && typeof item.kindLabel === "string" && typeof item.stale === "boolean" && (item.asOf === null || date(item.asOf))
      && (item.source === null || ["prices", "reported", "rate", "invested"].includes(item.source as string))
      && (!["prices", "reported"].includes(item.source as string) || date(item.asOf))
      && [item.value, item.valueGhs, item.investedGhs, item.gainGhs].every(nullableNumber)
      && Array.isArray(item.holdings) && item.holdings.every(holding => object(holding) && typeof holding.symbol === "string" && number(holding.quantity) && nullableNumber(holding.price) && nullableNumber(holding.value) && nullableString(holding.priceAsOf))
      && (item.maturity === null || object(item.maturity) && date(item.maturity.date) && number(item.maturity.daysLeft) && nullableNumber(item.maturity.valueAtMaturity));
  });
}

async function post(body: unknown): Promise<{ ok: true; portfolio: Portfolio } | { ok: false; text: string }> {
  try {
    const result = await requestMutationJson<{ ok?: unknown; portfolio?: unknown; text?: unknown } | null>("/api/investments", "POST", body);
    if (result?.ok === false) return { ok: false, text: typeof result.text === "string" ? result.text : "That investment could not be saved." };
    if (result?.ok !== true || !savedPortfolio(result.portfolio)) {
      requireMutationRecovery();
      throw new MutationUnconfirmedError();
    }
    return { ok: true, portfolio: result.portfolio };
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : "The investment result could not be confirmed. Reload before trying again." };
  }
}

export function InvestmentsClient({ initial }: { initial: InvestmentsData }) {
  const [saved, setPortfolio] = useState(initial.portfolio);
  // Cedi totals in their own currency when today's rate is known.
  const rate = initial.perGhs ?? null;
  const unit = rate === null ? "GHS" : initial.currency ?? "GHS";
  const portfolio = rate === null ? saved : portfolioIn(saved, rate);
  const [adding, setAdding] = useState(false);
  const items = portfolio.items;
  const maturing = items.filter((item) => item.maturity && item.maturity.daysLeft >= -7 && item.maturity.daysLeft <= 30).sort((a, b) => a.maturity!.date.localeCompare(b.maturity!.date))[0];
  const spread = items.map((item, index) => ({ item, index })).filter(({ item }) => (item.valueGhs ?? 0) > 0);
  const history = historyIn((initial.history ?? []).filter(Boolean), rate ?? 1);
  const top = Math.max(0, ...history.map((item) => item.putInGhs));
  const gain = portfolio.gainGhs, invested = portfolio.investedGhs;
  const thisMonth = (initial.thisMonthGhs ?? 0) * (rate ?? 1);

  return (
    <Unit.Provider value={unit}>
    <div className="alfred-invest">
      {items.length === 0 ? (
        <section className="start alfred-add" aria-labelledby="invest-start">
          <h2 id="invest-start">Add what you own</h2>
          <div className="choose">
            <Link href={`/chat?question=${encodeURIComponent("I'd like to add an investment.")}`} className="option alfred">
              <AlfredAvatar sizeClass="size-12" sizes="48px" />
              <span>Tell Alfred</span>
            </Link>
            <button type="button" className="option myself" onClick={() => setAdding(true)}>
              <span className="icon-tile"><Icon name="pencil-simple" /></span>
              <span>Add it myself</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="hero m-only" aria-label="What your investments are worth">
            <div className="left">
              <span className="label">Your investments are worth</span>
              <span className="amount"><small>{unit}</small> {plain(Math.round(portfolio.totalGhs * 100))}</span>
              {gain !== null && invested !== null && invested > 0 ? (
                <span className="gain"><Icon name={gain >= 0 ? "caret-up" : "caret-down"} />{gain >= 0 ? "Up" : "Down"} {cedis(Math.abs(gain), unit)} ({Math.abs((gain / invested) * 100).toFixed(1)}%) since you started</span>
              ) : null}
            </div>
            {top > 0 ? (
              <div className="bars" role="img" aria-label={`What you'd put in by the end of each month: ${history.map((item) => `${MONTHS[Number(item.month.slice(5, 7)) - 1]} ${cedis(item.putInGhs, unit)}`).join(", ")}`}>
                {history.map((item, index) => (
                  <div key={item.month} className={index === history.length - 1 ? "now" : undefined}>
                    <b style={{ height: `${12 + Math.round((item.putInGhs / top) * 76)}px` }} />
                    <span>{MONTHS[Number(item.month.slice(5, 7)) - 1]}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="stats">
              <div><span>You put in</span><b>{invested === null ? "Not known" : `${unit} ${whole(Math.round(invested * 100))}`}</b></div>
              <div><span>This month</span><b>{thisMonth ? signed(thisMonth > 0 ? "+" : "−", `${unit} ${whole(Math.round(thisMonth * 100))}`) : `${unit} 0`}</b></div>
            </div>
          </section>

          {maturing ? (
            <Link className="nudge m-only" href={`/chat?question=${encodeURIComponent(maturing.maturity!.daysLeft >= 0 ? `Remind me to roll over my ${maturing.investment.name} when it matures on ${shortDate(maturing.maturity!.date)}.` : `My ${maturing.investment.name} matured on ${shortDate(maturing.maturity!.date)}.`)}`}>
              <AlfredAvatar sizeClass="size-11" sizes="44px" />
              <span className="text">
                <b>Alfred</b>
                {maturing.maturity!.daysLeft >= 0
                  ? <span>Your {maturingName(maturing)} matures on <strong>{shortDate(maturing.maturity!.date)}</strong>. Want a reminder to roll it over?</span>
                  : <span>Your {maturingName(maturing)} matured on <strong>{shortDate(maturing.maturity!.date)}</strong>. What did you do with it?</span>}
              </span>
              <Icon name="caret-right" />
            </Link>
          ) : null}

          {spread.length ? (
            <section className="m-only" aria-labelledby="invest-where">
              <h2 id="invest-where" className="title">Where your money is</h2>
              <div className="card where">
                <span className="count">{spread.length === 1 ? "1 investment" : `${spread.length} investments`}</span>
                <span className="split">{spread.map(({ item, index }) => <b key={item.investment.id} style={{ ...swatch(index), flexGrow: item.valueGhs! }} />)}</span>
                <ul>
                  {spread.map(({ item, index }) => (
                    <li key={item.investment.id}><i style={swatch(index)} /><span>{item.investment.name}</span><b>{Math.round((item.valueGhs! / portfolio.totalGhs) * 100)}%</b></li>
                  ))}
                </ul>
              </div>
            </section>
          ) : null}

          <section className="m-only" aria-labelledby="invest-list">
            <div className="section-head">
              <h2 id="invest-list" className="title">Your investments</h2>
              <button type="button" onClick={() => setAdding(true)}>Add<Icon name="caret-right" /></button>
            </div>
            <ul className="card holdings">
              {items.map((item, index) => (
                <li key={item.investment.id}>
                  <div className="holding">
                    <i style={swatch(index)} />
                    <span className="what"><b>{item.investment.name}</b><small>{describe(item)}</small></span>
                    <span className="worth">
                      <b>{item.value === null ? "No value yet" : cedis(item.value, item.investment.currency)}</b>
                      {item.source !== "invested" && item.gainGhs !== null && item.investedGhs !== null && item.investedGhs > 0
                        ? <small className={item.gainGhs >= 0 ? "up" : "down"}>{signed(item.gainGhs >= 0 ? "+" : "−", cedis(Math.abs(item.gainGhs), unit))}</small>
                        : item.stale ? <small>Out of date</small> : null}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <WebInvestments portfolio={portfolio} history={history} thisMonth={thisMonth} maturing={maturing} spread={spread} />
        </>
      )}

      <div className="alfred-add">
        {items.length ? <button type="button" className="fab" aria-haspopup="dialog" onClick={() => setAdding(true)}><Icon name="plus" />Add an investment</button> : null}
        <AddInvestment open={adding} onClose={() => setAdding(false)} onSaved={setPortfolio} />
      </div>
    </div>
    </Unit.Provider>
  );
}

/** "38.1k" over each month's bar. */
const short = (value: number) => (Math.abs(value) >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value)));
const signedWhole = (value: number, unit: string) => (value ? signed(value > 0 ? "+" : "−", `${unit} ${whole(Math.round(Math.abs(value) * 100))}`) : `${unit} 0`);

/** The web layout ("Web / Activity · Investments"): a wide hero with the last six months, the investments as a table, and where the money is beside it. */
function WebInvestments({ portfolio, history, thisMonth, maturing, spread }: { portfolio: Portfolio; history: PutInMonth[]; thisMonth: number; maturing: InvestmentView | undefined; spread: { item: InvestmentView; index: number }[] }) {
  const unit = useContext(Unit);
  const gain = portfolio.gainGhs, invested = portfolio.investedGhs;
  const values = history.map((item) => item.putInGhs);
  const low = Math.min(...values), high = Math.max(...values);
  const upcoming = maturing?.maturity && maturing.maturity.daysLeft >= 0 ? { item: maturing, date: shortDate(maturing.maturity.date) } : null;
  return (
    <div className="web w-only">
      <section className="hero" aria-label="What your investments are worth">
        <div className="left">
          <span className="label">Your investments are worth</span>
          <span className="amount"><small>{unit}</small> {plain(Math.round(portfolio.totalGhs * 100))}</span>
          {gain !== null && invested !== null && invested > 0 ? (
            <span className="gain"><Icon name={gain >= 0 ? "caret-up" : "caret-down"} />{gain >= 0 ? "Up" : "Down"} {cedis(Math.abs(gain), unit)} ({Math.abs((gain / invested) * 100).toFixed(1)}%) since you started</span>
          ) : null}
          <div className="stats">
            <div><span>You put in</span><b>{invested === null ? "Not known" : `${unit} ${whole(Math.round(invested * 100))}`}</b></div>
            <div><span>Grown by</span><b>{gain === null ? "Not known" : signedWhole(gain, unit)}</b></div>
            <div><span>Added this month</span><b>{signedWhole(thisMonth, unit)}</b></div>
          </div>
        </div>
        {high > 0 ? (
          <div className="chart">
            <div className="chart-head"><b>Last {history.length} months</b><span>Put in by month end</span></div>
            <div className="bars" role="img" aria-label={`What you'd put in by the end of each month: ${history.map((item) => `${MONTHS[Number(item.month.slice(5, 7)) - 1]} ${cedis(item.putInGhs, unit)}`).join(", ")}`}>
              {history.map((item, index) => (
                <div key={item.month} className={index === history.length - 1 ? "now" : undefined}>
                  <small>{short(item.putInGhs)}</small>
                  <b style={{ height: `${52 + Math.round(high > low ? ((item.putInGhs - low) / (high - low)) * 88 : 88)}px` }} />
                  <span>{MONTHS[Number(item.month.slice(5, 7)) - 1]}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <div className="columns">
        <section aria-labelledby="invest-table">
          <h2 id="invest-table" className="title">Your investments</h2>
          <div className="card table">
            <div className="thead" aria-hidden="true"><span className="c-what">Investment</span><span>You put in</span><span>Worth now</span><span>Grown by</span></div>
            <ul>
              {portfolio.items.map((item, index) => (
                <li key={item.investment.id}>
                  <i style={swatch(index)} />
                  <span className="c-what"><b>{item.investment.name}</b><small>{[describe(item), item.maturity && item.maturity.daysLeft >= 0 ? `matures ${shortDate(item.maturity.date)}` : ""].filter(Boolean).join(" · ")}</small></span>
                  <span>{item.investedGhs === null ? "—" : cedis(item.investedGhs, unit)}</span>
                  <span>{item.value === null ? "No value yet" : cedis(item.value, item.investment.currency)}</span>
                  <span className={item.source !== "invested" && item.gainGhs !== null && (item.investedGhs ?? 0) > 0 ? (item.gainGhs >= 0 ? "up" : "down") : undefined}>
                    {item.source !== "invested" && item.gainGhs !== null && (item.investedGhs ?? 0) > 0 ? signed(item.gainGhs >= 0 ? "+" : "−", cedis(Math.abs(item.gainGhs), unit)) : "—"}
                  </span>
                </li>
              ))}
              <li className="total">
                <i />
                <span className="c-what"><b>Total</b><small>{portfolio.items.length === 1 ? "1 investment" : `${portfolio.items.length} investments`}</small></span>
                <span>{invested === null ? "—" : cedis(invested, unit)}</span>
                <span>{cedis(portfolio.totalGhs, unit)}</span>
                <span className={gain === null ? undefined : gain >= 0 ? "up" : "down"}>{gain === null ? "—" : signed(gain >= 0 ? "+" : "−", cedis(Math.abs(gain), unit))}</span>
              </li>
            </ul>
          </div>
        </section>

        <aside className="side">
          {spread.length ? (
            <section aria-labelledby="invest-spread">
              <h2 id="invest-spread" className="title">Where your money is</h2>
              <div className="card where">
                <span className="split">{spread.map(({ item, index }) => <b key={item.investment.id} style={{ ...swatch(index), flexGrow: item.valueGhs! }} />)}</span>
                <ul>
                  {spread.map(({ item, index }) => (
                    <li key={item.investment.id}><i style={swatch(index)} /><span>{item.investment.name}</span><b>{Math.round((item.valueGhs! / portfolio.totalGhs) * 100)}%</b></li>
                  ))}
                </ul>
              </div>
            </section>
          ) : null}
          {upcoming ? (
            <div className="card note">
              <div className="who"><AlfredAvatar sizeClass="size-11" sizes="44px" /><b>Alfred</b></div>
              <p>Your {maturingName(upcoming.item)} matures on <strong>{upcoming.date}</strong>. Want a reminder to roll it over or move the money?</p>
              <Link href={`/chat?question=${encodeURIComponent(`Remind me to roll over my ${upcoming.item.investment.name} when it matures on ${upcoming.date}.`)}`}>Remind me</Link>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

/** What a maturing investment is called in a sentence: "Treasury bill", "fixed deposit", "bond". One of a kind, so "matures" always fits. */
function maturingName(item: InvestmentView): string {
  return item.investment.kind === "tbill" ? item.kindLabel : item.kindLabel.toLowerCase();
}


/** One investment: what it's worth, where that number came from, and updating it. */
export function InvestmentCard({ item, onChange, onClose = () => undefined }: { item: InvestmentView; onChange: (portfolio: Portfolio) => void; onClose?: () => void }) {
  const unit = useContext(Unit);
  const { investment } = item;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  async function save(event: FormEvent) {
    event.preventDefault();
    setState({ busy: true, error: null });
    const result = await post({ op: "value", id: investment.id, value });
    if (!result.ok) return setState({ busy: false, error: result.text });
    onChange(result.portfolio);
    setEditing(false);
    setValue("");
    setState({ busy: false, error: null });
  }

  return (
    <Page label={investment.name} onEscape={onClose}>
      <div className="top">
        <button type="button" className="round" aria-label="Back" onClick={onClose}><Icon name="caret-left" /></button>
        {!editing ? <button type="button" className="pill" onClick={() => setEditing(true)}><Icon name="pencil-simple" />Update value</button> : null}
      </div>
      <div className="invest-summary">
        <div className="head">
          <span className="big-tile"><Icon name="chart-line-up" /></span>
          <span className="name"><b>{investment.name}</b><small>{describe(item)}</small></span>
          {item.stale ? <span className="tag">Out of date</span> : null}
        </div>
        <p className="worth-now"><b>{item.value === null ? "No value yet" : cedis(item.value, investment.currency)}</b>{investment.currency !== unit && item.valueGhs !== null ? <span>≈ {cedis(item.valueGhs, unit)}</span> : null}</p>
        <small className="source">{provenance(item)}</small>
        <dl>
          <div><dt>Put in</dt><dd>{item.investedGhs === null ? "Unknown cost basis" : item.investedGhs > 0 ? cedis(item.investedGhs, unit) : "—"}</dd></div>
          <div><dt>Gain</dt><dd>{item.source === "invested" || item.gainGhs === null || item.investedGhs === null || item.investedGhs <= 0 ? "—" : <span className={item.gainGhs >= 0 ? "up" : "down"}>{signed(item.gainGhs >= 0 ? "+" : "−", cedis(Math.abs(item.gainGhs), unit))} ({Math.abs((item.gainGhs / item.investedGhs) * 100).toFixed(1)}%)</span>}</dd></div>
        </dl>
      </div>
      {editing ? (
        <form className="update" onSubmit={save}>
          <label className="budget-amount">
            <span>{investment.currency}</span>
            <input inputMode="decimal" autoFocus aria-label="What it's worth now" placeholder="0.00" value={value} onChange={(event) => setValue(event.target.value)} />
          </label>
          {state.error ? <p className="problem" role="alert">{state.error}</p> : null}
          <div className="pair-buttons">
            <button type="button" className="btn quiet" onClick={() => setEditing(false)}>Cancel</button>
            <button type="submit" className="btn" disabled={state.busy || !value.trim()}>{state.busy ? "Saving…" : "Save"}</button>
          </div>
        </form>
      ) : null}
      {item.maturity ? (
        <div className="matures"><Icon name="sun-horizon" /><span>{item.maturity.daysLeft >= 0 ? `Matures ${shortDate(item.maturity.date)}` : `Matured ${shortDate(item.maturity.date)}`}{item.maturity.valueAtMaturity !== null ? `, about ${cedis(item.maturity.valueAtMaturity, investment.currency)}` : ""}</span></div>
      ) : null}
      {investment.importNotificationsPaused ? (
        <div className="matures"><Icon name="info" /><span>Notices paused after import. <Link href="/settings#data">Review import receipt</Link></span></div>
      ) : null}
      {item.holdings.length ? (
        <>
          <div className="section-head"><h2>Holdings</h2></div>
          <ul className="card holdings static">
            {item.holdings.map((holding) => (
              <li key={holding.symbol}>
                <span className="what"><b>{holding.symbol}</b><small>{holding.quantity.toLocaleString("en-US")} at {holding.price === null ? "—" : cedis(holding.price, investment.currency)}</small></span>
                <span className="worth"><b>{holding.value === null ? "—" : cedis(holding.value, investment.currency)}</b></span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Page>
  );
}

const EMPTY_FORM = { name: "", kind: "tbill" as InvestmentKind, currency: "GHS", value: "", principal: "", rate: "", maturesOn: "" };

/** Add an investment they already hold. */
export function AddInvestment({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (portfolio: Portfolio) => void }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const fixed = FIXED.includes(form.kind);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    setState({ busy: true, error: null });
    const result = await post({
      op: "add",
      name: form.name,
      kind: form.kind,
      currency: form.currency,
      value: fixed ? null : form.value || null,
      principal: fixed ? form.principal || null : null,
      rate: fixed && form.rate ? Number(form.rate) : null,
      maturesOn: fixed && form.maturesOn ? form.maturesOn : null,
    });
    if (!result.ok) return setState({ busy: false, error: result.text });
    onSaved(result.portfolio);
    setForm(EMPTY_FORM);
    setState({ busy: false, error: null });
    onClose();
  }

  if (!open) return null;
  return (
    <Sheet label="Add an investment" onClose={onClose}>
      <form className="add-investment" onSubmit={save}>
        <div className="sheet-title"><h2>Add an investment</h2></div>
        <label className="field-block">
          <span>Name</span>
          <input aria-label="Name" value={form.name} maxLength={80} required onChange={(event) => set({ name: event.target.value })} />
        </label>
        <fieldset>
          <legend>Kind</legend>
          <div className="pick">
            {INVESTMENT_KINDS.map((kind) => <button key={kind} type="button" aria-pressed={form.kind === kind} onClick={() => set({ kind, currency: kind === "us_stocks" ? "USD" : form.kind === "us_stocks" ? "GHS" : form.currency })}>{KIND_LABELS[kind]}</button>)}
          </div>
        </fieldset>
        <div className="segment" role="group" aria-label="Currency">
          <button type="button" aria-pressed={form.currency === "GHS"} onClick={() => set({ currency: "GHS" })}>Cedis</button>
          <button type="button" aria-pressed={form.currency === "USD"} onClick={() => set({ currency: "USD" })}>Dollars</button>
        </div>
        {fixed ? (
          <>
            <div className="pair">
              <label className="field-block"><span>Amount</span><input aria-label="Amount" inputMode="decimal" value={form.principal} onChange={(event) => set({ principal: event.target.value })} /></label>
              <label className="field-block"><span>Rate %</span><input aria-label="Rate %" inputMode="decimal" value={form.rate} onChange={(event) => set({ rate: event.target.value })} /></label>
            </div>
            <label className="field-block"><span>Matures</span><input aria-label="Matures" type="date" value={form.maturesOn} onChange={(event) => set({ maturesOn: event.target.value })} /></label>
          </>
        ) : (
          <label className="field-block"><span>Worth now</span><input aria-label="Worth now" inputMode="decimal" value={form.value} onChange={(event) => set({ value: event.target.value })} /></label>
        )}
        {state.error ? <p className="problem" role="alert">{state.error}</p> : null}
        <button type="submit" className="btn" disabled={state.busy || !form.name.trim()}>{state.busy ? "Adding…" : "Add"}</button>
      </form>
    </Sheet>
  );
}

export function InvestmentAssetsSummary({ cash, portfolio, timeZone = "UTC" }: { cash: IncludedAccountCash; portfolio: Portfolio; timeZone?: string }) {
  const assets = trackedAssets(cash, portfolio);
  const stamp = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
  const cashNote = cash.availability === "unavailable" ? "Account balances could not be loaded. Refresh to try again."
    : cash.availability === "migration-required" ? "Account balances are not available until account storage is set up."
    : !cash.count ? `No cash accounts are included in ${cash.currency}. Add or include an account to complete this total.`
    : cash.missingCount ? `${cash.missingCount} of ${cash.count} included account${cash.count === 1 ? " needs" : "s need"} a current reported balance.`
    : `${cash.count} included account${cash.count === 1 ? "" : "s"} · Reported balances, not live`;
  const totalNote = assets.reason === "cash-unavailable" ? "The combined total stays unavailable until all included cash balances are known."
    : assets.reason === "currency-unavailable" ? `The ${cash.currency} cash balance cannot be combined with GHS investments without an exchange rate.`
    : assets.reason === "investment-unavailable" ? "Some investments have no value in GHS yet, so the combined total stays unavailable."
    : "Included cash accounts + recorded investment values";
  return <section className="alfred-investments-assets" aria-label="Tracked assets">
    <div className="alfred-investments-assetsMain">
      <h2>Tracked assets</h2>
      <p className="alfred-investments-assetsValue">{assets.totalMinorGhs === null ? <span className="alfred-investments-assetsUnavailable">Total unavailable</span> : <span className="amount"><BigMoney value={assets.totalMinorGhs / 100} /></span>}</p>
      <p className="alfred-investments-assetsNote">{totalNote}</p>
      <p className="alfred-investments-assetsScope">Debts, loans and assets you haven&apos;t recorded are excluded. This is not your complete net worth.</p>
      <div className="alfred-investments-cashSummary">
        <div><h3>Cash accounts · {cash.currency}</h3><strong className="amount">{cash.totalMinor === null ? "Balance unavailable" : formatMinor(cash.totalMinor, cash.currency)}</strong></div>
        <p>{cashNote}</p>
        {cash.totalMinor === null && cash.knownSubtotalMinor !== null ? <p>Known balances: <span className="amount">{formatMinor(cash.knownSubtotalMinor, cash.currency)}</span> · Partial total</p> : null}
        {cash.oldestReportedAt ? <p>Oldest included report: <time dateTime={cash.oldestReportedAt}>{stamp.format(new Date(cash.oldestReportedAt))}</time></p> : null}
        {cash.excludedCount > 0 ? <p>{cash.excludedCount} account{cash.excludedCount === 1 ? " is" : "s are"} excluded or in another currency.</p> : null}
        {cash.accounts.length > 0 ? <details><summary>See included accounts</summary><ul>{cash.accounts.map((account) => <li key={account.id}><div><span>{account.label}</span>{account.reportedAt ? <time dateTime={account.reportedAt}>{stamp.format(new Date(account.reportedAt))}</time> : <small>Current reported balance needed</small>}</div><strong className="amount">{account.balanceMinor === null ? "—" : formatMinor(account.balanceMinor, cash.currency)}</strong></li>)}</ul></details> : null}
        {cash.currency === "USD" && assets.cashMinorGhs !== null && portfolio.usdGhs !== null ? <p>Combined total uses <span className="amount">{money(portfolio.usdGhs, "GHS")}</span> per US$1, the same rate as this portfolio.</p> : null}
        {accountsAreaOn() ? <Link href="/accounts">Manage accounts <span aria-hidden="true">↗</span></Link> : null}
      </div>
    </div>
    <dl className="alfred-investments-assetsBreakdown">
      <div><dt>{assets.unknownInvestmentCount > 0 ? "Known investment values" : "Investments are worth"}</dt><dd className="amount">{money(portfolio.totalGhs, "GHS")}</dd>{assets.unknownInvestmentCount > 0 ? <p>{assets.unknownInvestmentCount} investment{assets.unknownInvestmentCount === 1 ? " needs" : "s need"} a value in GHS.</p> : null}</div>
      <div><dt>You put in</dt><dd className={assets.investedGhs === null ? "" : "amount"}>{assets.investedGhs === null ? "Unknown cost basis" : money(assets.investedGhs, "GHS")}</dd>{assets.unknownBasisCount > 0 ? <p>Complete contribution history or currency conversion is missing for {assets.unknownBasisCount} investment{assets.unknownBasisCount === 1 ? "" : "s"}.</p> : null}</div>
      <div><dt>Gain so far</dt><dd className={assets.gainGhs === null ? "" : "amount"}>{assets.gainGhs === null ? "Unknown gain" : <Gain gain={assets.gainGhs} base={assets.investedGhs} />}</dd></div>
    </dl>
  </section>;
}

