"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { BUDGET_PICKS, INCOME_BRACKETS, bracketFor, type BudgetPick, type IncomeBracket } from "@/lib/onboarding/answers";
import { ICONS, type IconName } from "./icons";

export type Cat = "groceries" | "transport" | "eating" | "rent" | "utilities" | "data" | "income" | "invest" | "other";

export const tile = (c: Cat) => ({ "--fg": `var(--cat-${c})`, "--bgc": `var(--cat-${c}-bg)` }) as CSSProperties;

export function Icon({ name, className = "i" }: { name: IconName; className?: string }) {
  // The markup is our own static icon set, never anything people typed.
  return <svg className={className} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

export const iconMarkup = (name: IconName) => `<svg class="i" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${ICONS[name]}</svg>`;

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, reducedMotion() ? Math.min(ms, 60) : ms));
const buzz = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* not every browser allows it */ } };

/** Fades a widget out, then hands its answer back. */
function useLeave<T>(onDone: (value: T) => void) {
  const [phase, setPhase] = useState<"" | "picked" | "gone">("");
  const leave = async (value: T, pause = 0) => {
    setPhase("picked");
    if (pause) await wait(pause);
    setPhase("gone");
    await wait(320);
    onDone(value);
  };
  return { phase, leave };
}

export type ChoiceItem<V extends string> = { value: V; label: string; sub?: string; icon: IconName; c: Cat };

export function Choices<V extends string>({ items, multi = false, onDone }: { items: ChoiceItem<V>[]; multi?: boolean; onDone: (picked: ChoiceItem<V>[]) => void }) {
  const [picked, setPicked] = useState<V[]>([]);
  const { phase, leave } = useLeave(onDone);
  const locked = phase !== "";
  const pick = (item: ChoiceItem<V>) => {
    if (locked) return;
    if (multi) {
      setPicked((list) => (list.includes(item.value) ? list.filter((v) => v !== item.value) : [...list, item.value]));
      return;
    }
    // One answer: tapping it is the answer, as in the design.
    setPicked([item.value]);
    void leave([item], 380);
  };
  return (
    <div className={`choices${multi ? " multi" : ""}${phase ? " picked" : ""}${phase === "gone" ? " gone" : ""}`} role={multi ? "group" : "radiogroup"}>
      {items.map((item, i) => {
        const on = picked.includes(item.value);
        return (
          <button key={item.value} type="button" className={`choice${on ? " sel" : ""}`} style={{ animationDelay: `${80 + i * 70}ms` }} role={multi ? "checkbox" : "radio"} aria-checked={on} disabled={locked} onClick={() => pick(item)}>
            <span className="tile" style={tile(item.c)}><Icon name={item.icon} /></span>
            <span className="txt"><div className="l">{item.label}</div>{item.sub ? <div className="s">{item.sub}</div> : null}</span>
            <span className={`mark ${multi ? "box" : "dot"}`} aria-hidden="true">{multi ? <Icon name="check" /> : null}</span>
          </button>
        );
      })}
      {multi ? (
        <div className="foot">
          <button type="button" className="btn primary" disabled={!picked.length || locked} onClick={() => void leave(items.filter((item) => picked.includes(item.value)), 380)}>Continue</button>
        </div>
      ) : null}
    </div>
  );
}

export type CurrencyAnswer = { code: string; label: string };

/** The first few people in Alfred use most; any other currency is a search away. */
const COMMON_CURRENCIES = ["USD", "GHS", "NGN"];

/** The flag of the country a currency belongs to: its code starts with the country's letters (USD is US, GHS is GH). Shared currencies such as XOF have none. */
function flagFor(code: string): string | null {
  if (!/^[A-Z]{3}$/.test(code) || code.startsWith("X")) return null;
  return String.fromCodePoint(...[...code.slice(0, 2)].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

/** The names Alfred uses elsewhere, as in Settings. */
const OWN_NAMES: Record<string, string> = { GHS: "Ghana cedi", USD: "US dollar", NGN: "Nigerian naira", KES: "Kenyan shilling", GBP: "British pound", EUR: "Euro" };

function currencyName(code: string): string {
  if (OWN_NAMES[code]) return OWN_NAMES[code];
  let name = code;
  try { name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code; } catch { /* keep the code */ }
  // "South African Rand" reads as "South African rand", like "US dollar".
  const words = name.split(" ");
  if (words.length > 1 && /^[A-Z][a-z]+$/.test(words[words.length - 1])) words[words.length - 1] = words[words.length - 1].toLowerCase();
  return words.join(" ");
}
const capitalised = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** "First, which money do you use day to day?" ("Onboarding v2 / 0b Currency"). */
export function CurrencyPicker({ onDone }: { onDone: (answer: CurrencyAnswer) => void }) {
  const [picked, setPicked] = useState("USD");
  const [searching, setSearching] = useState(false);
  const [find, setFind] = useState("");
  const { phase, leave } = useLeave(onDone);
  const locked = phase !== "";
  const all = useMemo(() => {
    const codes = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : COMMON_CURRENCIES;
    return codes.map((code) => ({ code, name: capitalised(currencyName(code)) }));
  }, []);
  const term = find.trim().toLowerCase();
  const found = term ? all.filter((item) => item.code.toLowerCase().includes(term) || item.name.toLowerCase().includes(term)).slice(0, 6) : [];
  const common = COMMON_CURRENCIES.map((code) => ({ code, name: capitalised(currencyName(code)) }));
  const shown = searching ? found : common;
  const extra = !common.some((item) => item.code === picked) && !searching ? [{ code: picked, name: capitalised(currencyName(picked)) }] : [];
  return (
    <div className={`choices currency${phase ? " picked" : ""}${phase === "gone" ? " gone" : ""}`} role="radiogroup" aria-label="Your currency">
      {searching ? (
        <label className="find">
          <Icon name="magnifying-glass" />
          <input autoFocus value={find} placeholder="Search currencies" aria-label="Search currencies" onChange={(event) => setFind(event.target.value)} />
        </label>
      ) : null}
      {[...extra, ...shown].map((item, i) => {
        const on = picked === item.code;
        return (
          <button key={item.code} type="button" className={`choice${on ? " sel" : ""}`} style={{ animationDelay: `${80 + i * 70}ms` }} role="radio" aria-checked={on} disabled={locked}
            onClick={() => { setPicked(item.code); setSearching(false); setFind(""); }}>
            {flagFor(item.code) ? <span className="tile sym flag" aria-hidden="true">{flagFor(item.code)}</span> : <span className="tile sym">{item.code}</span>}
            <span className="txt"><div className="l">{item.name}</div><div className="s">{item.code}</div></span>
            <span className="mark tick" aria-hidden="true"><Icon name="check" /></span>
          </button>
        );
      })}
      {!searching ? (
        <button type="button" className="choice" style={{ animationDelay: `${80 + (extra.length + shown.length) * 70}ms` }} disabled={locked} onClick={() => setSearching(true)}>
          <span className="tile sym"><Icon name="magnifying-glass" /></span>
          <span className="txt"><div className="l">Another currency</div></span>
        </button>
      ) : null}
      <div className="foot">
        <button type="button" className="btn primary" disabled={locked || searching} onClick={() => void leave({ code: picked, label: capitalised(currencyName(picked)) }, 380)}>Continue</button>
      </div>
    </div>
  );
}

export type IncomeAnswer = { bracket: IncomeBracket; amount: string | null; label: string };

export function incomeLabels(currency: string): string[] {
  return [`Under ${currency} 2k`, `${currency} 2k – 5k`, `${currency} 5k – 10k`, `${currency} 10k – 20k`, `Over ${currency} 20k`];
}

export function IncomePicker({ currency, onLook, onDone }: { currency: string; onLook: (x: number) => void; onDone: (answer: IncomeAnswer) => void }) {
  const labels = incomeLabels(currency);
  const [value, setValue] = useState(0);
  const [typing, setTyping] = useState(false);
  const [exact, setExact] = useState("");
  const [bump, setBump] = useState(0);
  const [tick, setTick] = useState(0);
  const [gone, setGone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wallet = useRef<HTMLDivElement>(null);

  // Restarts the bump each time the wallet gets fuller.
  useEffect(() => {
    const el = wallet.current;
    if (!el || !bump) return;
    el.classList.remove("bump");
    void el.offsetWidth;
    el.classList.add("bump");
  }, [bump]);

  // Starts empty and fills to the middle, so the wallet visibly grows on arrival.
  useEffect(() => {
    const timer = window.setTimeout(() => { setValue(2); setBump((n) => n + 1); }, 250);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => { if (typing) input.current?.focus(); }, [typing]);

  const slide = (next: number) => {
    setTyping(false);
    if (next > value) setBump((n) => n + 1);
    setValue(next);
    setTick((n) => n + 1);
    buzz(6);
    onLook((next - 2) / 2);
  };
  const finish = async (answer: IncomeAnswer) => {
    setGone(true);
    await wait(320);
    onDone(answer);
  };
  const submit = () => {
    if (!typing) return void finish({ bracket: INCOME_BRACKETS[value], amount: null, label: labels[value] });
    const amount = Number(exact.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0 || amount >= 1e12) return input.current?.focus();
    const fixed = amount.toFixed(2);
    void finish({ bracket: bracketFor(amount), amount: fixed, label: `${currency} ${Number(fixed).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` });
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === "Enter") submit(); };

  return (
    <div className="income" style={gone ? { transition: "opacity .35s, transform .35s", opacity: 0, transform: "scale(.96)" } : undefined}>
      <div ref={wallet} className="wal" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- five fixed illustration states that crossfade */}
        {[1, 2, 3, 4, 5].map((n, i) => <img key={n} src={`/onboarding/wallet-0${n}.svg`} alt="" draggable={false} className={i === value ? "on" : undefined} />)}
      </div>
      <div className="amount">
        <div>
          {typing ? (
            <label className="typed"><span>{currency}</span><input ref={input} inputMode="decimal" placeholder="0" aria-label="Exact monthly income" value={exact} onChange={(event) => setExact(event.target.value)} onKeyDown={onKey} /></label>
          ) : (
            <button type="button" className="edit" aria-label="Type an exact amount" onClick={() => setTyping(true)}>
              <span key={tick} className={`big${tick ? " tick" : ""}`}>{labels[value]}</span><span className="pen"><Icon name="pencil-simple" /></span>
            </button>
          )}
        </div>
        <div className="per">{typing ? "a month, exactly" : "a month, roughly"}</div>
      </div>
      <div>
        <input className="range" style={{ "--fill": `${value * 25}%` } as CSSProperties} type="range" min={0} max={4} step={1} value={value} aria-label="Monthly income range" aria-valuetext={labels[value]} onChange={(event) => slide(Number(event.target.value))} />
        <div className="stops"><span>&lt;2k</span><span>2–5k</span><span>5–10k</span><span>10–20k</span><span>20k+</span></div>
      </div>
      <button type="button" className="btn primary" onClick={submit}>Continue</button>
    </div>
  );
}

export const PICK_LOOK: Record<BudgetPick, { icon: IconName; c: Cat }> = {
  groceries: { icon: "shopping-cart", c: "groceries" },
  transport: { icon: "car", c: "transport" },
  eating: { icon: "fork-knife", c: "eating" },
  rent: { icon: "house", c: "rent" },
  utilities: { icon: "lightning", c: "utilities" },
  data: { icon: "wifi-high", c: "data" },
};
const PICKS = Object.keys(BUDGET_PICKS) as BudgetPick[];

export function BudgetPicker({ onDone }: { onDone: (picks: BudgetPick[]) => void }) {
  const [picked, setPicked] = useState<BudgetPick[]>([]);
  const [gone, setGone] = useState(false);
  const toggle = (pick: BudgetPick) => {
    setPicked((list) => (list.includes(pick) ? list.filter((p) => p !== pick) : [...list, pick]));
    buzz(8);
  };
  const finish = async (picks: BudgetPick[]) => {
    setGone(true);
    await wait(320);
    onDone(picks);
  };
  return (
    <div className="bubbles" style={gone ? { transition: "opacity .35s, transform .35s", opacity: 0, transform: "scale(.96)" } : undefined}>
      <div className="bgrid">
        {PICKS.map((pick, i) => {
          const on = picked.includes(pick);
          return (
            <button key={pick} type="button" className={`bub${on ? " sel" : ""}`} style={{ ...tile(PICK_LOOK[pick].c), animationDelay: `${i * 60}ms` }} role="checkbox" aria-checked={on} onClick={() => toggle(pick)}>
              <span className="c"><Icon name={PICK_LOOK[pick].icon} /><span className="ok"><Icon name="check" /></span></span>
              {BUDGET_PICKS[pick].label}
            </button>
          );
        })}
      </div>
      <div className="foot">
        <button type="button" className="btn soft" disabled={gone} onClick={() => void finish([])}>Not now</button>
        <button type="button" className="btn primary" disabled={!picked.length || gone} onClick={() => void finish(PICKS.filter((p) => picked.includes(p)))}>
          {picked.length ? `Set ${picked.length} budget${picked.length > 1 ? "s" : ""}` : "Set budgets"}
        </button>
      </div>
    </div>
  );
}

/** "What should Alfred call you?": one field, filled in from Google when they signed up with it, and a way to skip. */
export function NamePicker({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const [gone, setGone] = useState(false);
  const finish = async (value: string) => {
    setGone(true);
    await wait(320);
    onDone(value.trim());
  };
  return (
    <form
      className={`choices name-field${gone ? " gone" : ""}`}
      onSubmit={(event) => { event.preventDefault(); if (name.trim() && !gone) void finish(name); }}
    >
      <label className="name-input">
        <span className="sr-only">Your name</span>
        <input autoFocus value={name} maxLength={80} autoComplete="given-name" autoCapitalize="words" placeholder="Your name" onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="foot">
        <button type="button" className="skip" disabled={gone} onClick={() => void finish("")}>Skip</button>
        <button type="submit" className="btn primary" disabled={!name.trim() || gone}>Continue</button>
      </div>
    </form>
  );
}
