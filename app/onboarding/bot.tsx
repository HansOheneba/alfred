"use client";

import { useEffect, useRef, type CSSProperties } from "react";

export type BotMood = "happy" | "think" | null;

/**
 * Alfred with live eyes: the body image with two glowing eyes on top that look
 * around and blink on their own. `look` points the eyes (-1 left to 1 right).
 */
export function Bot({ size, float = false, shadow = false, mood = null, look }: {
  size: number;
  float?: boolean;
  shadow?: boolean;
  mood?: BotMood;
  look?: { x: number; y: number } | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const held = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !look) return;
    held.current = true;
    el.style.setProperty("--look", String(look.x));
    el.style.setProperty("--lookY", String(look.y));
    const release = window.setTimeout(() => { held.current = false; }, 1500);
    return () => window.clearTimeout(release);
  }, [look]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const blink = (twice: boolean) => {
      const el = ref.current;
      if (!el) return;
      el.classList.add("blink");
      window.setTimeout(() => el.classList.remove("blink"), 110);
      if (twice) window.setTimeout(() => { el.classList.add("blink"); window.setTimeout(() => el.classList.remove("blink"), 110); }, 260);
    };
    const wander = () => {
      const el = ref.current;
      if (el && !held.current && !el.classList.contains("think")) {
        if (Math.random() < 0.62) {
          const looks = [-1, -0.6, 0, 0, 0.6, 1];
          el.style.setProperty("--look", String(looks[Math.floor(Math.random() * looks.length)]));
          el.style.setProperty("--lookY", (Math.random() * 0.8 - 0.3).toFixed(2));
        }
        if (Math.random() < 0.55) blink(Math.random() < 0.25);
      }
      timer = window.setTimeout(wander, 1400 + Math.random() * 1600);
    };
    timer = window.setTimeout(wander, 900);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div ref={ref} className={`alfred${float ? " float" : ""}${mood ? ` ${mood}` : ""}`} style={{ "--s": `${size}px` } as CSSProperties} aria-hidden="true">
      {shadow ? <i className="shadow" /> : null}
      <div className="head">
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed decorative cutout; the eyes are positioned over it by percentage */}
        <img src="/onboarding/alfred-body.png" alt="" draggable={false} />
        <i className="eye l" />
        <i className="eye r" />
      </div>
    </div>
  );
}
