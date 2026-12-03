"use client";

import { useEffect, useState } from "react";

import { useInstallState } from "@/app/components/pwa";
import type { GuideIcon, GuideSeg, HomeScreenGuide } from "@/lib/web/home-screen";
import { Icon } from "./parts";
import type { IconName } from "./icons";

const ICON: Record<GuideIcon, IconName> = {
  share: "share",
  "dots-three": "dots-three",
  "dots-three-vertical": "dots-three-vertical",
  list: "list",
  "plus-square": "plus-square",
  check: "check-circle",
  compass: "compass",
};

/** The picture plays: tap the browser's button, choose the menu item, confirm, then Alfred on the home screen. */
const PHASES = 4;
const STEP_FOR_PHASE = [0, 1, 2, 2];

/** "Put Alfred on your home screen", after onboarding, on phones only. */
export function HomeScreenScreen({ active, guide, onNext }: { active: boolean; guide: HomeScreenGuide | null; onNext: () => void }) {
  const install = useInstallState();
  const [phase, setPhase] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setPhase((n) => (n + 1) % PHASES), 2200);
    return () => window.clearInterval(timer);
  }, [active]);

  // Installed from the browser's own prompt or menu while this screen is open: carry on.
  useEffect(() => {
    if (active && install.kind === "installed") onNext();
  }, [active, install.kind, onNext]);

  if (!guide) return null;
  const prompt = install.kind === "prompt" && !guide.openIn ? install : null;
  const step = STEP_FOR_PHASE[phase];

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/chat`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className={`screen homescreen${active ? " on" : ""}`} aria-label="Add Alfred to your home screen" aria-hidden={!active} inert={!active}>
      <div className="pad-top" />
      <div className="scroll">
        <h2>Put Alfred on your home screen</h2>
        <div className={`hsprev art bar-${guide.bar}${guide.sheet ? " sheet-share" : ""} ph${phase}`} aria-hidden="true">
          <div className="hs-phone">
            <div className="hs-bar">
              <span className="hs-url">alfred</span>
              <span className="hs-btn"><Icon name={ICON[guide.button]} /></span>
            </div>
            <div className="hs-page">
              <i className="hs-a" /><i className="hs-u" /><i className="hs-a short" />
            </div>
            <div className="hs-menu">
              <div className="hs-list">
                {Array.from({ length: guide.sheet ? 6 : 2 }, (_, i) => <i key={i} className="hs-row" />)}
                <span className="hs-row on"><Icon name="plus-square" />{guide.menuItem}</span>
              </div>
            </div>
            <div className="hs-confirm">
              {/* eslint-disable-next-line @next/next/no-img-element -- the home screen icon itself, tiny and decorative */}
              <img src="/apple-touch-icon.png" alt="" width={44} height={44} />
              <span className="hs-name">Alfred</span>
              <span className="hs-go">{guide.confirm}</span>
            </div>
            <div className="hs-home">
              {Array.from({ length: 7 }, (_, i) => <i key={i} />)}
              {/* eslint-disable-next-line @next/next/no-img-element -- the home screen icon itself, tiny and decorative */}
              <span className="hs-app"><img src="/apple-touch-icon.png" alt="" width={48} height={48} /><b>Alfred</b></span>
            </div>
          </div>
        </div>
        <ol className="hs-steps">
          {guide.steps.map((item, i) => (
            <li key={i} className={i === step ? "on" : undefined}>
              <span className="hs-num">{i + 1}</span>
              <span className="hs-t"><Words segs={item.text} /></span>
              <span className="hs-i"><Icon name={ICON[item.icon]} /></span>
            </li>
          ))}
        </ol>
      </div>
      <div className="actions">
        {prompt ? (
          <button type="button" className="btn primary" onClick={async () => { if (await prompt.install()) onNext(); }}>Add to home screen</button>
        ) : guide.openIn ? (
          <button type="button" className="btn primary" onClick={() => void copyLink()}>{copied ? "Link copied" : "Copy link"}</button>
        ) : (
          <button type="button" className="btn primary" onClick={onNext}>Done</button>
        )}
        <button type="button" className="btn ghost" onClick={onNext}>Not now</button>
      </div>
    </section>
  );
}

function Words({ segs }: { segs: GuideSeg[] }) {
  return <>{segs.map((seg, i) => (typeof seg === "string" ? <span key={i}>{seg}</span> : <strong key={i}>{seg.strong}</strong>))}</>;
}
