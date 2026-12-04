"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { REMINDER_STRENGTHS, type OnboardingAnswers } from "@/lib/onboarding/answers";
import { firstSpendHref, setupExamples } from "@/lib/web/home-setup";
import { Bot, type BotMood } from "./bot";
import { CurrencyPicker, NamePicker, wait, type CurrencyAnswer } from "./parts";
import { CheckinsScreen, RemindersScreen, type Slot } from "./screens";
import { homeScreenGuide, phoneBrowser, type HomeScreenGuide, type PhoneBrowser } from "@/lib/web/home-screen";
import { HomeScreenScreen } from "./home-screen";
import { BalanceTextsScreens, type GuideVersion, type ShortcutStep, type TextsPhase } from "./balance-texts";
import type { FirstText } from "@/lib/bank/first-text";
import { afterSave, afterTexts } from "@/lib/onboarding/balance-texts";

/** Five screens, then the first spend: Welcome, name, currency (asked in turn on "chat"), check-in times, reminders. On an iPhone, connecting balance texts comes next; on a phone, adding Alfred to the home screen comes before the first spend. */
export type Screen = "welcome" | "chat" | "checkins" | "reminders" | "texts" | "home" | "first";
type Seg = string | { strong: string };
type Widget = "name" | "currency";
type Line =
  | { id: number; kind: "alfred"; segs: Seg[] }
  | { id: number; kind: "you"; text: string }
  | { id: number; kind: "typing" }
  | { id: number; kind: "widget"; widget: Widget };
type NewLine = Line extends infer L ? (L extends Line ? Omit<L, "id"> : never) : never;
type Answers = { name: string; currency: string };

const START_SLOTS: Slot[] = [
  { key: "morning", name: "Morning", time: "08:00", on: true },
  { key: "afternoon", name: "Afternoon", time: "13:00", on: true },
  { key: "evening", name: "Evening", time: "19:00", on: true },
];
/** Thrown into the chat script when the screen goes away, so it stops quietly. */
class Stopped extends Error {}

const noSubscription = () => () => {};
const readPhoneBrowser = (): PhoneBrowser | null => phoneBrowser({
  userAgent: navigator.userAgent,
  standalone: matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
});

/** Questions in the chat, for its progress dots. */
const QUESTIONS = 2;

export function OnboardingFlow({ name: startName, currency, nearby, start = "welcome", browser, textsGuide, textsStart, textsLink, textsFirst }: {
  ownerId: string;
  name: string;
  currency: string;
  /** The currencies to offer first, from where the person is. */
  nearby?: readonly string[];
  /** For the design preview: open on a later screen. */
  start?: Screen;
  /** For the design preview: show the home screen steps for this browser instead of the one in use. */
  browser?: PhoneBrowser;
  /** An iPhone with bank texts on: offer to connect balance texts once the answers are saved, with the Shortcuts steps for its iOS. */
  textsGuide?: GuideVersion;
  /** For the design preview: open balance texts on a later screen, with this first text. */
  textsStart?: TextsPhase;
  textsLink?: ShortcutStep;
  textsFirst?: FirstText;
}) {
  const [name, setName] = useState(startName);
  const [screen, setScreen] = useState<Screen>(start);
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
  // Only a phone that isn't already running Alfred from its home screen gets the steps.
  const found = useSyncExternalStore(noSubscription, readPhoneBrowser, () => null);
  const guide = useMemo<HomeScreenGuide | null>(() => {
    const shown = browser ?? found;
    return shown ? homeScreenGuide(shown, typeof navigator === "undefined" ? "" : navigator.userAgent) : null;
  }, [browser, found]);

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
      await say(["First, what should I ", { strong: "call you" }, "?"], 600);
      const called = await ask<string>("name");
      await you(called);
      setName(called);

      setStep(2);
      await say([`Nice to meet you, ${called}. Which money do you use `, { strong: "day to day" }, "?"], 600);
      const chosen = await ask<CurrencyAnswer>("currency");
      await you(chosen.label);
      setMoney(chosen.code);

      setAnswers({ name: called, currency: chosen.code });
      go("checkins");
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
      checkIns: { morning: slot("morning"), afternoon: slot("afternoon"), evening: slot("evening") },
      reminderStrength: REMINDER_STRENGTHS[level],
    };
    try {
      const response = await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string };
      if (!response.ok || !result.ok) throw new Error(result.text || "Alfred couldn't save that. Try again.");
      go(afterSave({ balanceTexts: textsGuide !== undefined, homeScreen: guide !== null }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Alfred couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const toFirst = useCallback(() => {
    setSeen((list) => (list.includes("home") ? list : [...list, "home"]));
    setScreen("first");
  }, []);
  const fromTexts = () => go(afterTexts({ homeScreen: guide !== null }));

  // One tap logs a first spend sized for their currency, in chat, where its saved line and Undo show.
  const firstSpend = setupExamples(money)[0];

  return (
    <div className="alfred-onboarding">
      <div className={`stage${screen === "chat" ? " in-chat" : ""}`}>
        <div className="brand" aria-hidden="true"><Bot size={32} /><span>Alfred</span></div>
        <Welcome active={screen === "welcome"} className={screenClass("welcome")} onStart={() => void runChat()} />

        <section className={`screen talk${screenClass("chat")}`} aria-label="Set up with Alfred" {...shown("chat")}>
          <div className="pad-top" />
          <div className="art talk-art" aria-hidden="true">
            <div className="rings"><i /><i /></div>
            <Bot size={190} float shadow mood={headMood} look={headLook} />
          </div>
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
              return <CurrencyPicker key={line.id} nearby={nearby} onDone={done} />;
            })}
          </div>
        </section>

        <CheckinsScreen active={screen === "checkins"} name={name} slots={slots} onSlots={setSlots} onNext={() => go("reminders")} />
        <RemindersScreen active={screen === "reminders"} level={level} onLevel={setLevel} saving={saving} error={error} onFinish={() => void finish()} />

        {textsGuide ? <BalanceTextsScreens active={screen === "texts"} guide={textsGuide} start={textsStart} link={textsLink} first={textsFirst} onDone={fromTexts} /> : null}

        <HomeScreenScreen active={screen === "home"} guide={guide} onNext={toFirst} />

        <section className={`screen done${screenClass("first")}`} aria-label="Log your first spend" {...shown("first")}>
          <div className="aurora" aria-hidden="true"><b /><b /><b /></div>
          <div className="art" style={{ position: "relative" }}>{screen === "first" ? <Cheer size={170} float shadow /> : null}</div>
          <h2 style={{ position: "relative" }}>Log your first spend</h2>
          <a className="btn light" href={firstSpendHref(firstSpend)} style={{ position: "relative" }}>{firstSpend}</a>
          <a className="btn quiet-light" href="/chat" style={{ position: "relative" }}>Not now</a>
        </section>
      </div>
    </div>
  );
}

/** "0 Welcome": Alfred in rings, Meet Alfred. and Get started. */
function Welcome({ active, className, onStart }: { active: boolean; className: string; onStart: () => void }) {
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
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
      <div className="hero art" aria-hidden="true">
        <div className="rings"><i /><i /></div>
        <Bot size={190} float shadow look={look} />
      </div>
      <div className="copy">
        <h1>Meet Alfred.</h1>
        <p>Keeps track of <strong>every payment</strong> you mention.</p>
      </div>
      <div className="actions">
        <button type="button" className="btn primary" onClick={onStart}>Get started</button>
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
