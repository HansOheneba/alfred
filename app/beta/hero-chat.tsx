"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { AlfredBubble, PaymentRow, SiteIcon, WhereItWent, YouBubble, type MonthSlice } from "./parts";

const MONTH: MonthSlice[] = [
  { label: "Rent", amount: "GHS 1,500.00", share: 1500, tone: "rent" },
  { label: "Groceries", amount: "GHS 640.00", share: 640, tone: "groceries" },
  { label: "Eating out", amount: "GHS 310.00", share: 310, tone: "eating" },
  { label: "Everything else", amount: "GHS 455.00", share: 455, tone: "other" },
];

type Beat = { who: "you"; text: string } | { who: "alfred"; text: string } | { who: "card"; node: ReactNode };

/** The hero animation: money in, a spend, then where the month went. Matches the Figma keyframes. */
const BEATS: Beat[] = [
  { who: "you", text: "Got paid today, 4,200" },
  { who: "alfred", text: "Nice. Added GHS 4,200.00 to your money in for December." },
  { who: "card", node: <PaymentRow name="Salary" category="Salary" type="income" meta="Money in · Today" amount="+GHS 4,200.00" /> },
  { who: "you", text: "Lunch with Ama, 85" },
  { who: "alfred", text: "Logged GHS 85.00 for lunch with Ama, under Eating out." },
  { who: "card", node: <PaymentRow name="Lunch with Ama" category="Eating out" meta="Eating out · Today" amount="−GHS 85.00" /> },
  { who: "you", text: "Where did my money go this month?" },
  { who: "alfred", text: "Here’s December so far." },
  { who: "card", node: <WhereItWent slices={MONTH} /> },
];

const SUMMARY = "An example chat. Someone tells Alfred they got paid GHS 4,200 and Alfred adds it as money in. They say lunch with Ama cost 85 and Alfred logs it under Eating out. They ask where their money went and Alfred shows December by category.";

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new Error("stopped")); }, { once: true });
  });

/** Runs before first paint: when motion is allowed, the thread starts hidden instead of flashing the full chat. */
export const HERO_CHAT_SCRIPT = `try{if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.dataset.betaAnim="1"}catch(e){}`;

export function HeroChat() {
  const frame = useRef<HTMLElement>(null);
  // Starts with the whole conversation, so the page reads fully before scripts run and for reduced motion.
  const [shown, setShown] = useState(BEATS.length);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const node = frame.current;
    if (!node || document.documentElement.dataset.betaAnim !== "1") return;
    const controller = new AbortController();
    const { signal } = controller;

    async function play() {
      setShown(0);
      setPlaying(true);
      await sleep(500, signal);
      for (let index = 0; index < BEATS.length; index++) {
        const beat = BEATS[index];
        if (beat.who === "you") {
          for (let length = 1; length <= beat.text.length; length++) {
            setDraft(beat.text.slice(0, length));
            await sleep(38, signal);
          }
          await sleep(350, signal);
          setDraft("");
        } else if (beat.who === "alfred") {
          await sleep(250, signal);
          setThinking(true);
          await sleep(900, signal);
          setThinking(false);
        } else {
          await sleep(300, signal);
        }
        setShown(index + 1);
        await sleep(beat.who === "card" ? 900 : 350, signal);
      }
    }

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      play().catch(() => undefined);
    }, { threshold: 0.35 });
    observer.observe(node);
    return () => { observer.disconnect(); controller.abort(); };
  }, []);

  return (
    <figure ref={frame} className="beta-hero-chat" aria-label={SUMMARY}>
      <div className={`beta-hero-thread${playing ? " is-playing" : ""}`} aria-hidden="true">
        {BEATS.slice(0, shown).map((beat, index) => (
          <div key={index} className="beta-beat">
            {beat.who === "you" ? <YouBubble>{beat.text}</YouBubble> : beat.who === "alfred" ? <AlfredBubble>{beat.text}</AlfredBubble> : <div className="beta-beat-card">{beat.node}</div>}
          </div>
        ))}
        {thinking ? (
          <div className="beta-beat beta-alfred">
            <AlfredAvatar sizeClass="beta-alfred-avatar" sizes="56px" />
            <p className="beta-bubble beta-bubble-alfred beta-thinking">
              <span className="alfred-dot" /><span className="alfred-dot" style={{ animationDelay: "0.15s" }} /><span className="alfred-dot" style={{ animationDelay: "0.3s" }} />
            </p>
          </div>
        ) : null}
      </div>
      <div className="beta-composer" aria-hidden="true">
        <span className="beta-composer-plus"><SiteIcon name="plus" size={20} /></span>
        <span className={`beta-composer-text${draft ? " has-text" : ""}`}>{draft || "Tell Alfred…"}</span>
        <SiteIcon name="mic" size={20} className="beta-composer-mic" />
        <span className="beta-composer-send"><SiteIcon name="send" size={20} /></span>
      </div>
    </figure>
  );
}
