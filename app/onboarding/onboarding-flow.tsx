"use client";

import { useRouter } from "next/navigation";
import { cloneElement, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";

import { BUDGET_PICKS, REMINDER_STRENGTHS, trackedCategories, type BudgetPick, type InvestChoice, type MoneyPlace, type OnboardingAnswers } from "@/lib/onboarding/answers";
import { Bot, type BotMood } from "./bot";
import { BudgetPicker, Choices, CurrencyPicker, Icon, IncomePicker, NamePicker, PICK_LOOK, tile, wait, type ChoiceItem, type CurrencyAnswer, type IncomeAnswer } from "./parts";
import { CheckinsScreen, RemindersScreen, clock, type Slot } from "./screens";
import { INVEST_CACHE_PREFIX } from "./invest-cache";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type Screen = "welcome" | "chat" | "ready" | "checkins" | "reminders" | "done";
type Seg = string | { strong: string };
type Widget = "name" | "currency" | "income" | "places" | "invest" | "budgets";
type Line =
  | { id: number; kind: "alfred"; segs: Seg[] }
  | { id: number; kind: "you"; text: string }
  | { id: number; kind: "typing" }
  | { id: number; kind: "widget"; widget: Widget };
type NewLine = Line extends infer L ? (L extends Line ? Omit<L, "id"> : never) : never;
type Answers = { name: string; currency: string; income: IncomeAnswer; places: ChoiceItem<MoneyPlace>[]; invest: InvestChoice; budgets: BudgetPick[] };

const PLACES: ChoiceItem<MoneyPlace>[] = [
  { value: "bank", label: "Bank account", icon: "bank", c: "transport" },
  { value: "mobile_wallet", label: "Mobile wallet", sub: "Mobile money or a payment app", icon: "device-mobile", c: "groceries" },
  { value: "cash", label: "Cash", icon: "money", c: "income" },
];
const INVEST: ChoiceItem<InvestChoice>[] = [
  { value: "yes", label: "Yes, I invest", sub: "T-bills, funds, stocks…", icon: "chart-line-up", c: "invest" },
  { value: "planning", label: "Not yet, but I plan to", icon: "piggy-bank", c: "eating" },
  { value: "no", label: "No", icon: "hand-coins", c: "data" },
];
const START_SLOTS: Slot[] = [
  { key: "morning", name: "Morning", time: "08:00", on: true },
  { key: "afternoon", name: "Afternoon", time: "13:00", on: true },
  { key: "evening", name: "Evening", time: "19:00", on: true },
];
/** Confetti on the ready screen, placed as in the design: x and y on a 390-wide screen, size, colour, angle. */
const CONFETTI: [number, number, number, number, string, number][] = [
  [70, 70, 6, 12, "data", 20], [110, 40, 8, 8, "invest", -30], [300, 60, 8, 8, "groceries", 40], [330, 110, 6, 12, "transport", -15],
  [52, 140, 8, 8, "eating", 60], [280, 150, 8, 8, "utilities", 25], [150, 30, 6, 12, "data", 10], [245, 28, 8, 8, "invest", -45],
  [90, 190, 8, 8, "groceries", 35], [310, 195, 6, 12, "transport", -20], [30, 95, 8, 8, "eating", 15], [360, 150, 8, 8, "utilities", 50],
  [200, 18, 6, 12, "data", -10], [128, 170, 8, 8, "invest", 70],
];

const joinList = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : items[0] ?? "");

/** Thrown into the chat script when the screen goes away, so it stops quietly. */
class Stopped extends Error {}

/** Questions in the chat, for its progress dots. */
const QUESTIONS = 6;

export function OnboardingFlow({ ownerId, name: startName, currency }: { ownerId: string; name: string; currency: string }) {
  const [name, setName] = useState(startName);
  const [screen, setScreen] = useState<Screen>("welcome");
  const [seen, setSeen] = useState<Screen[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [typing, setTyping] = useState(false);
  const [step, setStep] = useState(1);
  const [money, setMoney] = useState(currency);
  const [headMood, setHeadMood] = useState<BotMood>(null);
  const [headLook, setHeadLook] = useState<{ x: number; y: number } | null>(null);
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [slots, setSlots] = useState(START_SLOTS);
  const [level, setLevel] = useState(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const nextId = useRef(0);
  const live = useRef(true);
  const answer = useRef<((value: unknown) => void) | null>(null);
  const thread = useRef<HTMLDivElement>(null);

  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    const el = thread.current;
    if (el) requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  }, [lines]);

  const go = (next: Screen) => {
    setSeen((list) => (list.includes(screen) ? list : [...list, screen]));
    setScreen(next);
  };
  const screenClass = (id: Screen) => (screen === id ? " on" : seen.includes(id) ? " off" : "");
  const shown = (id: Screen) => ({ "aria-hidden": screen !== id, inert: screen !== id });

  /* ---------- Chat script ---------- */
  const pause = async (ms: number) => { await wait(ms); if (!live.current) throw new Stopped(); };
  const add = (line: NewLine) => { const id = ++nextId.current; setLines((list) => [...list, { ...line, id } as Line]); return id; };
  const drop = (id: number) => setLines((list) => list.filter((line) => line.id !== id));
  const say = async (segs: Seg[], thinking = 650) => {
    const dots = add({ kind: "typing" });
    setTyping(true); setHeadMood("think");
    await pause(thinking);
    drop(dots); setTyping(false); setHeadMood(null); setHeadLook({ x: 0.4, y: 0 });
    add({ kind: "alfred", segs });
    const words = segs.reduce<number>((n, seg) => n + (typeof seg === "string" ? seg : seg.strong).split(/\s+/).filter(Boolean).length, 0);
    await pause(words * 28 + 500);
  };
  const you = async (text: string) => { add({ kind: "you", text }); await pause(450); };
  const ask = <T,>(widget: Widget) => new Promise<T>((resolve) => {
    const id = add({ kind: "widget", widget });
    answer.current = (value) => { answer.current = null; drop(id); resolve(value as T); };
  });

  const runChat = async () => {
    go("chat");
    try {
      await pause(500);
      await say(["Hi, I'm Alfred. A few quick questions and you're set."], 700);
      await say(["First, what should Alfred ", { strong: "call you" }, "?"], 600);
      const called = await ask<string>("name");
      await you(called || "Skip");
      setName(called);

      setStep(2);
      await say([called ? `Nice to meet you, ${called}. Which money do you use ` : "No problem. Which money do you use ", { strong: "day to day" }, "?"], 600);
      const chosen = await ask<CurrencyAnswer>("currency");
      await you(chosen.label);
      setMoney(chosen.code);

      setStep(3);
      await say(["Roughly how much comes in ", { strong: "each month" }, "?"], 600);
      const income = await ask<IncomeAnswer>("income");
      await you(income.label);

      setStep(4);
      await say(["Nice. Where do you keep your money?"], 700);
      const places = await ask<ChoiceItem<MoneyPlace>[]>("places");
      await you(places.map((place) => place.label).join(", "));

      setStep(5);
      await say(["Do you have any ", { strong: "investments" }, "?"], 650);
      const [invest] = await ask<ChoiceItem<InvestChoice>[]>("invest");
      await you(invest.label);

      setStep(6);
      await say(["Last one. What do you want to keep a budget on?"], 700);
      const budgets = await ask<BudgetPick[]>("budgets");
      await you(budgets.length ? budgets.map((pick) => BUDGET_PICKS[pick].label).join(", ") : "Not now");
      setHeadMood("happy");
      await say(["Perfect. Give me a second…"], 500);
      await pause(700);
      setHeadMood(null);

      setAnswers({ name: called, currency: chosen.code, income, places, invest: invest.value, budgets });
      go("ready");
    } catch (stopped) {
      if (!(stopped instanceof Stopped)) throw stopped;
    }
  };

  /* ---------- Save ---------- */
  const finish = async () => {
    if (!answers || saving) return;
    setSaving(true);
    setError("");
    const slot = (key: Slot["key"]) => { const found = slots.find((item) => item.key === key)!; return { enabled: found.on, time: found.time }; };
    const body: OnboardingAnswers = {
      preferredName: answers.name,
      currency: answers.currency,
      incomeBracket: answers.income.bracket,
      incomeAmount: answers.income.amount,
      moneyPlaces: answers.places.map((place) => place.value),
      investChoice: answers.invest,
      budgets: answers.budgets,
      checkIns: { morning: slot("morning"), afternoon: slot("afternoon"), evening: slot("evening") },
      reminderStrength: REMINDER_STRENGTHS[level],
    };
    try {
      const response = await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string };
      if (!response.ok || !result.ok) throw new Error(result.text || "Alfred couldn't save that. Try again.");
      try { localStorage.setItem(INVEST_CACHE_PREFIX + ownerId, answers.invest === "no" ? "0" : "1"); } catch { /* storage can be off */ }
      go("done");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Alfred couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const on = slots.filter((slot) => slot.on).sort((a, b) => a.time.localeCompare(b.time));

  return (
    <div className="alfred-onboarding">
      <div className={`stage${screen === "chat" ? " in-chat" : ""}`}>
        <div className="brand" aria-hidden="true"><Bot size={32} /><span>Alfred</span></div>
        <Welcome active={screen === "welcome"} className={screenClass("welcome")} onStart={() => void runChat()} />

        <section className={`screen talk${screenClass("chat")}`} aria-label="Set up with Alfred" {...shown("chat")}>
          <div className="pad-top" />
          <header className="chat-head">
            <div className="who">
              <Bot size={40} mood={headMood} look={headLook} />
              <div>
                <div className="name">Alfred</div>
                <div className={`status${typing ? " is-typing" : ""}`}><span>Setting things up</span><span>Typing…</span></div>
              </div>
            </div>
            <div className="progress" aria-label={`Question ${step} of ${QUESTIONS}`}>
              {Array.from({ length: QUESTIONS }, (_, index) => index + 1).map((n) => <i key={n} className={n < step ? "p-done" : n === step ? "p-now" : undefined} />)}
            </div>
          </header>
          <div className="thread" ref={thread} aria-live="polite">
            {lines.map((line) => {
              if (line.kind === "typing") return <div key={line.id} className="typing"><i /><i /><i /></div>;
              if (line.kind === "you") return <div key={line.id} className="msg-u">{line.text}</div>;
              if (line.kind === "alfred") return <div key={line.id} className="msg-a"><Words segs={line.segs} /></div>;
              const done = (value: unknown) => answer.current?.(value);
              if (line.widget === "name") return <NamePicker key={line.id} initial={startName} onDone={done} />;
              if (line.widget === "currency") return <CurrencyPicker key={line.id} onDone={done} />;
              if (line.widget === "income") return <IncomePicker key={line.id} currency={money} onLook={(x) => setHeadLook({ x, y: -0.2 })} onDone={done} />;
              if (line.widget === "places") return <Choices key={line.id} items={PLACES} multi onDone={done} />;
              if (line.widget === "invest") return <Choices key={line.id} items={INVEST} onDone={done} />;
              return <BudgetPicker key={line.id} onDone={done} />;
            })}
          </div>
        </section>

        <section className={`screen ready${screenClass("ready")}${screen === "ready" ? " go" : ""}`} aria-label="Your Alfred" {...shown("ready")}>
          <div className="glow" aria-hidden="true"><b /><b /></div>
          <div className="pad-top" />
          <div className="confetti" aria-hidden="true">
            {CONFETTI.map(([x, y, w, h, c, turn], i) => (
              <i key={i} style={{ left: `${(x / 390) * 100}%`, top: y, width: w, height: h, background: `var(--cat-${c})`, "--turn": `${turn}deg`, animationDelay: `${0.1 + (i % 7) * 0.06}s` } as CSSProperties} />
            ))}
          </div>
          <div className="top">
            {screen === "ready" ? <Cheer size={120} float /> : null}
            <h2>Your Alfred is ready</h2>
            <p className="sub">Built from your answers.</p>
          </div>
          <div className="deck">{answers ? <Deck answers={answers} /> : null}</div>
          <div className="actions"><button type="button" className="btn primary" onClick={() => go("checkins")}>Choose check-in times</button></div>
        </section>

        <CheckinsScreen active={screen === "checkins"} name={name} slots={slots} onSlots={setSlots} onNext={() => go("reminders")} />
        <RemindersScreen active={screen === "reminders"} level={level} onLevel={setLevel} saving={saving} error={error} onFinish={() => void finish()} />

        <section className={`screen done${screenClass("done")}`} aria-label="All set" {...shown("done")}>
          <div className="aurora" aria-hidden="true"><b /><b /><b /></div>
          <div style={{ position: "relative" }}>{screen === "done" ? <Cheer size={170} float shadow /> : null}</div>
          <h2 style={{ position: "relative" }}>{on.length ? `See you at ${clock(on[0].time).replace(":00", "")}` : "You're all set"}</h2>
          <p style={{ position: "relative" }}>
            {on.length ? `Alfred will check in at ${joinList(on.map((slot) => clock(slot.time)))}. Message Alfred any time.` : "Check-ins are off. Message Alfred any time."}
          </p>
          <a className="btn light" href="/dashboard" style={{ position: "relative" }}>Go to Home</a>
        </section>
      </div>
    </div>
  );
}

/** Signs out in this browser only, so switching accounts here leaves other devices signed in. True once it worked. */
export async function signOutHere(client: { auth: { signOut: (options: { scope: "local" }) => Promise<{ error: unknown }> } }): Promise<boolean> {
  try {
    const { error } = await client.auth.signOut({ scope: "local" });
    return !error;
  } catch {
    return false;
  }
}

/** "0 Welcome": Alfred in rings, Meet Alfred., Get started, and a way out for someone who already has an account. */
function Welcome({ active, className, onStart }: { active: boolean; className: string; onStart: () => void }) {
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  const haveAccount = async () => {
    setLeaving(true);
    setFailed(false);
    if (!(await signOutHere(createSupabaseBrowserClient()))) {
      setLeaving(false);
      setFailed(true);
      return;
    }
    router.replace("/login");
    router.refresh();
  };
  return (
    <section
      className={`screen welcome${className}`}
      aria-label="Welcome"
      aria-hidden={!active}
      inert={!active}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        setLook({ x: Number((((event.clientX - box.left) / box.width) * 2 - 1).toFixed(2)), y: Number((((event.clientY - box.top) / box.height) * 2 - 1.2).toFixed(2)) });
      }}
    >
      <div className="pad-top" />
      <div className="hero" aria-hidden="true">
        <div className="rings"><i /><i /></div>
        <Bot size={190} float shadow look={look} />
      </div>
      <div className="copy">
        <h1>Meet Alfred.</h1>
        <p>Keeps track of <strong>every payment</strong> you mention.</p>
      </div>
      <div className="actions">
        {failed ? <p className="err" role="alert">Alfred couldn&apos;t sign you out. Try again.</p> : null}
        <button type="button" className="btn primary" onClick={onStart}>Get started</button>
        <button type="button" className="btn ghost" disabled={leaving} onClick={() => void haveAccount()}>I already have an account</button>
      </div>
    </section>
  );
}

/** Alfred, happy for a moment when a screen opens. */
function Cheer({ size, float, shadow }: { size: number; float?: boolean; shadow?: boolean }) {
  const [mood, setMood] = useState<BotMood>("happy");
  useEffect(() => { const timer = window.setTimeout(() => setMood(null), 2000); return () => window.clearTimeout(timer); }, []);
  return <Bot size={size} float={float} shadow={shadow} mood={mood} />;
}

/** Alfred's words appear one at a time. */
function Words({ segs }: { segs: Seg[] }) {
  let index = 0;
  const words = (text: string) => text.split(/(\s+)/).filter(Boolean).map((part, i) => (/^\s+$/.test(part) ? " " : <span key={i} className="w" style={{ animationDelay: `${index++ * 28}ms` }}>{part}</span>));
  return <>{segs.map((seg, i) => (typeof seg === "string" ? <span key={i}>{words(seg)}</span> : <strong key={i}>{words(seg.strong)}</strong>))}</>;
}

/** Each category onboarding will keep track of, with the first pick that led to it (for its look). No amounts: limits only come from them. */
export function budgetsToMake(answers: Pick<Answers, "budgets">): { category: string; pick: BudgetPick }[] {
  return trackedCategories(answers.budgets).map((category) => ({ category, pick: answers.budgets.find((pick) => BUDGET_PICKS[pick].category === category)! }));
}

function Deck({ answers }: { answers: Answers }) {
  const cards: ReactElement<{ delay?: string }>[] = [
    <Card key="income" icon="chart-line-up" c="income" label="Monthly income" value={answers.income.label} />,
  ];
  // The categories saving will track: picks that share a category (Groceries and Eating out are both Food) become one.
  const budgets = budgetsToMake(answers);
  if (budgets.length) {
    cards.push(
      <Card key="budgets" icon="chart-pie-slice" c="groceries" label="Budgets" value={`${budgets.length} to watch`}>
        <div className="chips">{budgets.map((budget) => <span key={budget.category} className="chip" style={tile(PICK_LOOK[budget.pick].c)}><Icon name={PICK_LOOK[budget.pick].icon} />{budget.category}</span>)}</div>
      </Card>,
    );
  }
  if (answers.invest === "yes") cards.push(<Card key="invest" icon="trend-up" c="invest" label="Investments" value="Portfolio tracking on" />);
  return <>{cards.map((card, i) => cloneElement(card, { delay: `${0.35 + i * 0.14}s` }))}</>;
}

function Card({ icon, c, label, value, delay, children }: { icon: Parameters<typeof Icon>[0]["name"]; c: Parameters<typeof tile>[0]; label: string; value: string; delay?: string; children?: ReactNode }) {
  return (
    <div className="card" style={{ animationDelay: delay }}>
      <div className="hd">
        <span className="tile" style={tile(c)}><Icon name={icon} /></span>
        <div><div className="k">{label}</div><div className="v">{value}</div></div>
      </div>
      {children}
    </div>
  );
}
