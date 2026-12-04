"use client";

import { useRouter } from "next/navigation";
import { useEffect, useReducer, useRef, useState } from "react";

import { categoryLook } from "@/app/components/category-look";
import { sendJson } from "@/app/components/ui";
import { linkStep, nextPhase, shortcutFileHref, shortcutIcloudUrl, SHORTCUTS_APP, SHORTCUTS_GUIDES, textsPhases, watchLinked, type GuideVersion, type ShortcutStep, type TextsPhase } from "@/lib/onboarding/balance-texts";
import { Bot } from "./bot";
import { Icon, tile } from "./parts";
import type { IconName } from "./icons";

export type { GuideVersion, ShortcutStep, TextsPhase };

/** A new key, and the Link to my account address that hands it to the shortcut. Only the address is kept. */
const createLink = () => sendJson<{ link: string }>("/api/bank/token", "POST", {}).then((result) => result.link);

/** "Connect balance texts", iPhone only: add the Send to Alfred shortcut, then turn on one Message automation. */
export function BalanceTextsScreens({ active, guide: version, start = "intro", link: startLink = "add", onDone }: {
  active: boolean;
  /** The Shortcuts steps that match this iPhone's iOS. */
  guide: GuideVersion;
  /** For the design preview: open on a later screen. */
  start?: TextsPhase;
  /** Where Add Send to Alfred opens: `linking` when the shortcut has just come back with ?linked=1. */
  link?: ShortcutStep;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<TextsPhase>(start);
  const [link, dispatchLink] = useReducer(linkStep, startLink);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const linkUrl = useRef<Promise<string> | null>(null);

  const guide = SHORTCUTS_GUIDES[version];
  const phases = textsPhases(guide);
  const screenClass = (id: TextsPhase) => (active && phase === id ? " on" : phases.indexOf(id) < phases.indexOf(phase) ? " off" : "");
  const shown = (id: TextsPhase) => ({ "aria-hidden": !(active && phase === id), inert: !(active && phase === id) });

  const advance = (from: TextsPhase) => {
    const next = nextPhase(from, guide);
    if (next) setPhase(next);
    else onDone();
  };

  // Made when the shortcut is added, so Link to my account can open Shortcuts straight from the tap.
  const linkNow = () => {
    if (!linkUrl.current) {
      const made = createLink();
      linkUrl.current = made;
      made.catch(() => { if (linkUrl.current === made) linkUrl.current = null; });
    }
    return linkUrl.current;
  };

  const addShortcut = () => {
    setError("");
    linkNow().catch(() => undefined);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    window.location.assign(shortcutIcloudUrl(window.location.host) ?? shortcutFileHref(window.location.origin, { userAgent: navigator.userAgent, standalone }));
    window.setTimeout(() => dispatchLink("add"), 800);
  };

  const linkAccount = async () => {
    setError("");
    setBusy(true);
    try {
      const url = await linkNow();
      dispatchLink("link");
      window.location.href = url;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Alfred couldn't link your shortcut. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // Linking: the shortcut opens Alfred again once it has the key, so check until Alfred has heard from it.
  useEffect(() => {
    if (!active || phase !== "shortcut" || link !== "linking") return;
    return watchLinked(() => dispatchLink("linked"));
  }, [active, phase, link]);

  return (
    <>
      <section className={`screen bt${screenClass("intro")}`} aria-label="Log your balance texts" {...shown("intro")}>
        <div className="pad-top" />
        <div className="scroll">
          <h2>Want Alfred to log your balance texts for you?</h2>
          <BalanceTextsPicture />
          <ol className="bt-list">
            <Row n={1} title="Add the shortcut" />
            <Row n={2} title="Turn on the automation" />
          </ol>
          <div className="bt-trust">
            <span className="bt-lock"><Icon name="lock" /></span>
            <span className="bt-text"><b>Only payment texts reach Alfred.</b><small>Codes, chats and everything else stay on your phone.</small></span>
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => setPhase("shortcut")}>Set it up</button>
          <button type="button" className="btn secondary" onClick={onDone}>Not now</button>
        </div>
      </section>

      <section className={`screen bt${screenClass("shortcut")}`} aria-label="Add Send to Alfred" {...shown("shortcut")}>
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 1 of 2</p>
          <h2>Add Send to Alfred</h2>
          <div className="bt-sheet" aria-hidden="true">
            <span className="bt-app"><Bot size={52} />{link === "linked" ? <span className="bt-badge"><Icon name="check" /></span> : null}</span>
            <b>Send to Alfred</b>
            {link === "add" ? <span className="bt-ios">Add Shortcut</span> : null}
          </div>
          {link === "add" ? null : (
            <ol className="bt-list" aria-live="polite">
              <Row done title="Shortcut added" />
              {link === "linked" ? <Row done title="Linked to your account" /> : <Row waiting title="Linked to your account" />}
            </ol>
          )}
        </div>
        <div className="actions">
          {error && phase === "shortcut" ? <p className="err" role="alert">{error}</p> : null}
          {link === "add" ? (
            <button type="button" className="btn primary" onClick={addShortcut}>Add the shortcut</button>
          ) : link === "linked" ? (
            <button type="button" className="btn primary" onClick={() => advance("shortcut")}>Next</button>
          ) : (
            <>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void linkAccount()}>Link to my account</button>
              <button type="button" className="btn secondary" onClick={addShortcut}>Add it again</button>
            </>
          )}
        </div>
      </section>

      <section className={`screen bt${screenClass("automation")}`} aria-label="Make it automatic" {...shown("automation")}>
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 2 of 2</p>
          <h2>Make it automatic</h2>
          <div className="bt-player">
            <div className="bt-player-screen">
              <GuidePicture pictures={guide.pictures} name="poster" alt="The Shortcuts app" />
              {guide.video ? <video src={guide.video} autoPlay muted loop playsInline aria-label="Setting up the automation in Shortcuts" /> : null}
            </div>
          </div>
          <a className="bt-link" href={SHORTCUTS_APP}>Open Shortcuts<Icon name="arrow-out" /></a>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => advance("automation")}>Show me step by step</button>
          <button type="button" className="btn secondary" onClick={onDone}>I&apos;ve done it</button>
        </div>
      </section>

      {guide.steps.map((step, index) => {
        const id: TextsPhase = `guide-${index + 1}`;
        const last = index === guide.steps.length - 1;
        return (
          <section key={id} className={`screen bt${screenClass(id)}`} aria-label={step.title.join("")} {...shown(id)}>
            <div className="pad-top" />
            <div className="scroll">
              <p className="bt-step">{index + 1} of {guide.steps.length}</p>
              <h2>{step.title.map((part, at) => (at % 2 ? <span key={at} className="bt-tap">{part}</span> : part))}</h2>
              <GuidePicture pictures={guide.pictures} name={step.picture} alt={step.alt} width={step.width} height={step.height} className="bt-shot" />
            </div>
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => advance(id)}>{last ? "Done" : "Next"}</button>
              <a className="btn secondary" href={SHORTCUTS_APP}>Open Shortcuts</a>
            </div>
          </section>
        );
      })}

    </>
  );
}

/** A drawing of a Shortcuts screen, in the version that matches the theme. */
function GuidePicture({ pictures, name, alt, width = 224, height = 501, className = "" }: { pictures: string; name: string; alt: string; width?: number; height?: number; className?: string }) {
  return (
    <>
      {(["light", "dark"] as const).map((theme) => (
        // eslint-disable-next-line @next/next/no-img-element -- a fixed drawing in /public, already sized for phones
        <img key={theme} className={`${className} bt-${theme}`.trim()} src={`${pictures}/${name}-${theme}.png`} alt={alt} width={width} height={height} />
      ))}
    </>
  );
}

function Row({ n, done, waiting, title }: { n?: number; done?: boolean; waiting?: boolean; title: string }) {
  return (
    <li className="bt-row">
      {done ? <span className="bt-num ok"><Icon name="check" /></span> : waiting ? <span className="bt-num waiting" /> : <span className="bt-num">{n}</span>}
      <span className="bt-text"><b>{title}</b></span>
    </li>
  );
}

/**
 * A MoMo text turning into Alfred's log card. Outside onboarding it goes
 * without the card's Cancel and Confirm, so they aren't taken for real choices.
 */
export function BalanceTextsPicture({ buttons = true }: { buttons?: boolean }) {
  return (
    <div className="bt-picture">
      <div className="bt-hero bt-preview" aria-hidden="true">
        <div className="bt-sms"><b>MoMo</b><span>Payment of GHS 45.00 to KOFI CHOP BAR. Balance GHS 312.40</span></div>
        <Icon name="caret-down" className="i bt-down" />
        <LogCard payee="Kofi Chop Bar" detail="Eating out" amount="GHS 45.00" look={categoryLook("Eating out")} buttons={buttons} />
      </div>
    </div>
  );
}

type Look = { tone: Parameters<typeof tile>[0]; icon: IconName };

/** A payment as Alfred's Confirm card shows it: what it was, its category, the amount, then Cancel and Confirm. */
function LogCard({ payee, detail, amount, look, buttons }: { payee: string; detail: string; amount: string; look: Look; buttons: boolean }) {
  return (
    <div className="bt-card">
      <div className="bt-card-top">
        <span className="tile" style={tile(look.tone)}><Icon name={look.icon} /></span>
        <span className="bt-text"><b>{payee}</b><small>{detail}</small></span>
        <strong>{amount}</strong>
      </div>
      {buttons ? <div className="bt-card-buttons"><span className="btn secondary">Cancel</span><span className="btn primary">Confirm</span></div> : null}
    </div>
  );
}

/**
 * The step outside onboarding: leaving it goes back to Settings. Next keeps the page alive after leaving it,
 * so each new visit from Settings starts over (keyed on bfcacheId), while Back still returns to the same screen.
 */
export function BalanceTextsOnly({ guide, linked = false }: {
  guide: GuideVersion;
  /** The shortcut opened Alfred with ?linked=1 after saving the key: open on Add Send to Alfred and check. */
  linked?: boolean;
}) {
  const router = useRouter();
  return (
    <div className="alfred-onboarding">
      <div className="stage">
        <BalanceTextsScreens key={router.bfcacheId} active guide={guide} start={linked ? "shortcut" : "intro"} link={linked ? "linking" : "add"} onDone={() => router.push("/settings?open=automated-logging")} />
      </div>
    </div>
  );
}
