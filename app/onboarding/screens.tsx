"use client";

import { useEffect, useRef, useState } from "react";

import { BusyLabel } from "@/app/components/status";
import { Bot } from "./bot";
import { ReminderPreview } from "@/app/components/reminder-preview";
import { CHECKIN_FREQUENCIES, type CheckinFrequency } from "@/lib/reminders/frequency";
import { Icon, iconMarkup, reducedMotion, tile, type Cat } from "./parts";
import type { IconName } from "./icons";
import { fitTime, timeBounds, type SlotKey as RangeSlot } from "@/lib/reminders/slot-range";

const SLOT_KEY: Record<string, RangeSlot> = { morning: "morning", afternoon: "commute", evening: "evening" };

export type SlotKey = "morning" | "afternoon" | "evening";
export type Slot = { key: SlotKey; name: string; time: string };

const SLOT_LOOK: Record<SlotKey, { icon: IconName; c: Cat }> = {
  morning: { icon: "sun-horizon", c: "utilities" },
  afternoon: { icon: "sun", c: "groceries" },
  evening: { icon: "moon-stars", c: "rent" },
};

/** What each check-in says. Matches the reminder text the server sends. */
export function checkInText(key: SlotKey, name: string): string {
  const to = name ? `, ${name}` : "";
  if (key === "morning") return `Morning${to}! Anything to log from last night?`;
  if (key === "afternoon") return `Good afternoon${to}! Spent anything since this morning?`;
  return `${name ? `${name}, evening` : "Evening"} check-in. How did today go?`;
}

/** "13:00" as "1:00 PM". */
export function clock(hhmm: string): string {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}

/** The sun's place along the arc: 6 AM at the left, 9 PM at the right. */
const along = (hhmm: string) => {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return Math.min(1, Math.max(0, (hours + minutes / 60 - 6) / 15));
};
const arcPoint = (t: number) => {
  const angle = Math.PI * (1 - t);
  return { x: 175 + 155 * Math.cos(angle), y: 178 - 155 * Math.sin(angle) };
};

export function CheckinsScreen({ active, name, slots, onSlots, onNext }: {
  active: boolean;
  name: string;
  slots: Slot[];
  onSlots: (slots: Slot[]) => void;
  onNext: () => void;
}) {
  const [current, setCurrent] = useState(0);
  const [swap, setSwap] = useState(0);
  const sky = useRef<HTMLDivElement>(null);
  const arc = useRef<SVGSVGElement>(null);
  const sun = useRef<HTMLDivElement>(null);
  const sunAt = useRef<number | null>(null);
  const frame = useRef(0);
  const latest = useRef(slots);
  useEffect(() => { latest.current = slots; }, [slots]);

  const place = (t: number) => {
    const box = sky.current, svg = arc.current, el = sun.current;
    if (!box || !svg || !el) return;
    const outer = box.getBoundingClientRect(), inner = svg.getBoundingClientRect();
    const point = arcPoint(t), scale = inner.width / 350;
    el.style.left = `${inner.left - outer.left + point.x * scale}px`;
    el.style.top = `${inner.top - outer.top + point.y * scale}px`;
    const night = t > 0.72, dawn = t < 0.3;
    el.style.background = night ? "radial-gradient(circle at 40% 35%,#f3efff,#c9bdf5)" : dawn ? "radial-gradient(circle at 40% 35%,#fff6d6,#ffb347)" : "radial-gradient(circle at 40% 35%,#fffbe6,#ffd23f)";
    el.style.boxShadow = night ? "0 0 30px 8px rgba(201,189,245,.55)" : "0 0 40px 12px rgba(255,200,80,.6)";
    el.style.color = night ? "#4a2b8c" : "#c27a00";
    const icon = night ? "moon-stars" : "sun";
    if (el.dataset.icon !== icon) { el.dataset.icon = icon; el.innerHTML = iconMarkup(icon); }
    const layer = (cls: string, on: boolean) => { const node = box.querySelector<HTMLElement>(`.${cls}`); if (node) node.style.opacity = on ? "1" : "0"; };
    layer("dawn", dawn); layer("day", !dawn && !night); layer("dusk", night); layer("stars", night);
  };

  const glide = (to: number) => {
    cancelAnimationFrame(frame.current);
    const from = sunAt.current ?? to, start = performance.now(), length = reducedMotion() ? 1 : 1100;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / length), eased = 1 - Math.pow(1 - k, 3);
      sunAt.current = from + (to - from) * eased;
      place(sunAt.current);
      if (k < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  const select = (index: number, list = slots) => {
    setCurrent(index);
    setSwap((n) => n + 1);
    glide(along(list[index].time));
  };

  // Plays through each check-in, morning to evening, then starts again.
  useEffect(() => {
    if (!active) return;
    sunAt.current = null;
    let at = -1;
    const next = () => {
      const list = latest.current;
      const following = at + 1 < list.length ? at + 1 : 0;
      // Back to morning: the sun starts again rather than sliding backwards.
      if (following <= at) sunAt.current = null;
      at = following;
      select(at, list);
    };
    const first = requestAnimationFrame(next);
    const timer = window.setInterval(next, 3200);
    const resize = () => { if (sunAt.current !== null) place(sunAt.current); };
    window.addEventListener("resize", resize);
    return () => { cancelAnimationFrame(first); window.clearInterval(timer); cancelAnimationFrame(frame.current); window.removeEventListener("resize", resize); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once each time the screen opens
  }, [active]);

  const update = (index: number, change: Partial<Slot>) => {
    const next = slots.map((slot, i) => (i === index ? { ...slot, ...change } : slot));
    onSlots(next);
    return next;
  };
  const shown = slots[current];

  return (
    <section className={`screen checkins${active ? " on" : ""}`} aria-label="Check-in times" aria-hidden={!active} inert={!active}>
      <div className="pad-top" />
      <div className="scroll">
        <h2>When should I check in?</h2>
        <div className="sky art" ref={sky}>
          <div className="layer dawn" /><div className="layer day" /><div className="layer dusk" /><div className="layer stars" />
          <svg className="arc" viewBox="0 0 350 180" aria-hidden="true" ref={arc}>
            <path d="M20 178 A155 155 0 0 1 330 178" fill="none" stroke="rgba(255,255,255,.7)" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" />
            <g>{slots.map((slot) => { const p = arcPoint(along(slot.time)); return <circle key={slot.key} cx={p.x} cy={p.y} r="5" fill="#fff" stroke="rgba(0,0,0,.12)" />; })}</g>
          </svg>
          <div className="body" ref={sun} />
          <div key={swap} className={`notif${swap ? " swap" : ""}`}>
            <Bot size={34} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="t">Alfred <span>{clock(shown.time)}</span></div>
              <div className="b">{checkInText(shown.key, name)}</div>
            </div>
          </div>
          <div className="dots" aria-hidden="true">
            {slots.map((slot, i) => <i key={slot.key} className={i === current ? "on" : ""} />)}
          </div>
        </div>
        <div className="times">
          {slots.map((slot, i) => (
            <div key={slot.key} className="trow" style={{ animationDelay: `${i * 70}ms` }}>
              <span className="tile" style={tile(SLOT_LOOK[slot.key].c)}><Icon name={SLOT_LOOK[slot.key].icon} /></span>
              <span className="n">{slot.name}</span>
              <input type="time" value={slot.time} aria-label={`${slot.name} time`} {...timeBounds(SLOT_KEY[slot.key])} onChange={(event) => { if (event.target.value) select(i, update(i, { time: fitTime(SLOT_KEY[slot.key], event.target.value) })); }} />
            </div>
          ))}
        </div>
      </div>
      <div className="actions"><button type="button" className="btn primary" onClick={onNext}>Continue</button></div>
    </section>
  );
}


export function RemindersScreen({ active, frequency, onFrequency, saving, error, onFinish }: {
  active: boolean;
  frequency: CheckinFrequency;
  onFrequency: (frequency: CheckinFrequency) => void;
  saving: boolean;
  error: string;
  onFinish: () => void;
}) {
  return (
    <section className={`screen reminders${active ? " on" : ""}`} aria-label="Reminders" aria-hidden={!active} inert={!active}>
      <div className="pad-top" />
      <div className="scroll">
        <h2>How often should I check in?</h2>
        <ReminderPreview className="art" />
        <div className="levels" role="radiogroup" aria-label="How often Alfred checks in">
          {CHECKIN_FREQUENCIES.map((item) => (
            <button key={item.value} type="button" className={`lvl${item.value === frequency ? " on" : ""}`} role="radio" aria-checked={item.value === frequency} onClick={() => onFrequency(item.value)}>
              <i className="dot" /><span className="n">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="actions">
        {error ? <p className="err" role="alert">{error}</p> : null}
        <button type="button" className="btn primary" disabled={saving} aria-busy={saving} onClick={onFinish}><BusyLabel busy={saving}>Start using Alfred</BusyLabel></button>
      </div>
    </section>
  );
}
