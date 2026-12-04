"use client";

import { useRouter } from "next/navigation";
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";

import { categoryLook } from "@/app/components/category-look";
import { sendJson } from "@/app/components/ui";
import type { FirstText } from "@/lib/bank/first-text";
import { formatAmount } from "@/lib/finance/money";
import { linkStep, nextPhase, SAMPLE_TEXT_HREF, shortcutFileHref, shortcutIcloudUrl, SHORTCUTS_APP, SHORTCUTS_GUIDES, textsPhases, watchLinked, type GuideVersion, type ShortcutStep, type TextsPhase } from "@/lib/onboarding/balance-texts";
import { Bot } from "./bot";
import { Icon, tile } from "./parts";
import type { IconName } from "./icons";

export type { GuideVersion, ShortcutStep, TextsPhase };
const POLL_MS = 3000;

/** A new key, and the Link to my account address that hands it to the shortcut. Only the address is kept. */
const createLink = () => sendJson<{ link: string }>("/api/bank/token", "POST", {}).then((result) => result.link);

const switchTestMode = (on: boolean) =>
  fetch("/api/bank/test-mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }), keepalive: true }).catch(() => undefined);

/**
 * "Connect balance texts", iPhone only: add the Send to Alfred shortcut, turn on one
 * Message automation, then wait for the first text, which shows as its card.
 */
export function BalanceTextsScreens({ active, guide: version, start = "intro", link: startLink = "add", first: shownFirst = null, onDone }: {
  active: boolean;
  /** The Shortcuts steps that match this iPhone's iOS. */
  guide: GuideVersion;
  /** For the design preview: open on a later screen. */
  start?: TextsPhase;
  /** Where Add Send to Alfred opens: `linking` when the shortcut has just come back with ?linked=1. */
  link?: ShortcutStep;
  /** For the design preview: the text the last screen shows. */
  first?: FirstText | null;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<TextsPhase>(start);
  const [first, setFirst] = useState<FirstText | null>(shownFirst);
  const [link, dispatchLink] = useReducer(linkStep, startLink);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const linkUrl = useRef<Promise<string> | null>(null);
  // Test mode as it was before "Text myself a test", so the step only undoes its own change.
  const testModeWas = useRef<boolean | null>(null);
  const turnedTestModeOn = useRef(false);

  const guide = SHORTCUTS_GUIDES[version];
  const phases = textsPhases(guide);
  const screenClass = (id: TextsPhase) => (active && phase === id ? " on" : phases.indexOf(id) < phases.indexOf(phase) ? " off" : "");
  const shown = (id: TextsPhase) => ({ "aria-hidden": !(active && phase === id), inert: !(active && phase === id) });

  const restoreTestMode = () => {
    if (!turnedTestModeOn.current) return;
    turnedTestModeOn.current = false;
    void switchTestMode(false);
  };
  const leave = () => { restoreTestMode(); onDone(); };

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

  const textMyself = () => {
    if (testModeWas.current === false && !turnedTestModeOn.current) {
      turnedTestModeOn.current = true;
      void switchTestMode(true);
    }
    window.location.href = SAMPLE_TEXT_HREF;
  };

  // Waiting: learn whether test mode is on, then check for the first text until it comes.
  useEffect(() => {
    if (!active || phase !== "waiting") return;
    let stopped = false;
    let timer = 0;
    if (testModeWas.current === null) {
      fetch("/api/bank/test-mode", { cache: "no-store" })
        .then((response) => response.json() as Promise<{ ok?: boolean; testMode?: boolean }>)
        .then((result) => { if (result.ok && testModeWas.current === null) testModeWas.current = result.testMode === true; })
        .catch(() => undefined);
    }
    const check = async () => {
      try {
        const response = await fetch("/api/bank/first-text", { cache: "no-store" });
        const result = (await response.json()) as { ok?: boolean; first?: FirstText | null };
        if (!stopped && result.ok && result.first) {
          setFirst(result.first);
          setPhase("connected");
          return;
        }
      } catch {
        // Offline for a moment: the next check tries again.
      }
      if (!stopped) timer = window.setTimeout(() => void check(), POLL_MS);
    };
    void check();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [active, phase]);

  // A test text has done its job: real texts log again from here.
  useEffect(() => {
    if (phase !== "connected" || !turnedTestModeOn.current) return;
    turnedTestModeOn.current = false;
    void switchTestMode(false);
  }, [phase]);

  const cancelFirst = async () => {
    if (first?.mode !== "live" || !first.transactionId) return leave();
    setBusy(true);
    setError("");
    try {
      await sendJson("/api/transactions", "DELETE", { transactionId: first.transactionId });
      leave();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That couldn't be removed. Try again.");
    } finally {
      setBusy(false);
    }
  };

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
            <Row n={3} title="Check it works" />
          </ol>
          <div className="bt-trust">
            <span className="bt-lock"><Icon name="lock" /></span>
            <span className="bt-text"><b>Only payment texts reach Alfred.</b><small>Codes, chats and everything else stay on your phone.</small></span>
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => setPhase("shortcut")}>Set it up</button>
          <button type="button" className="btn secondary" onClick={leave}>Not now</button>
        </div>
      </section>

      <section className={`screen bt${screenClass("shortcut")}`} aria-label="Add Send to Alfred" {...shown("shortcut")}>
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 1 of 3</p>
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
            <button type="button" className="btn primary" onClick={() => setPhase(nextPhase("shortcut", guide))}>Next</button>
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
          <p className="bt-step">Step 2 of 3</p>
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
          <button type="button" className="btn primary" onClick={() => setPhase(nextPhase("automation", guide))}>Show me step by step</button>
          <button type="button" className="btn secondary" onClick={() => setPhase("waiting")}>I&apos;ve done it</button>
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
              <button type="button" className="btn primary" onClick={() => setPhase(nextPhase(id, guide))}>{last ? "Done" : "Next"}</button>
              <a className="btn secondary" href={SHORTCUTS_APP}>Open Shortcuts</a>
            </div>
          </section>
        );
      })}

      <section className={`screen bt${screenClass("waiting")}`} aria-label="Waiting for your first balance text" {...shown("waiting")}>
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 3 of 3</p>
          <h2>Waiting for your first balance text</h2>
          <div className="bt-hero bt-listen" aria-hidden="true">
            <span className="bt-rings"><i /><i /><Bot size={86} /></span>
          </div>
          <ol className="bt-list" aria-live="polite">
            <Row done title="Shortcut added" />
            <Row done title="Automation on" />
            <Row waiting title="First balance text" detail="Pay or get paid with MoMo" />
          </ol>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={textMyself}>Text myself a test</button>
          <button type="button" className="btn secondary" onClick={leave}>Wait for a real one</button>
        </div>
      </section>

      <section className={`screen bt${screenClass("connected")}`} aria-label={first?.mode === "test" ? "Test received" : "Connected"} {...shown("connected")}>
        <div className="pad-top" />
        <div className="scroll">
          <div className="bt-top">
            <Bot size={110} mood={phase === "connected" ? "happy" : null} />
            <h2>{first?.mode === "test" ? "Test received" : "Connected"}</h2>
            <p>Here&apos;s your first one.</p>
          </div>
          {first ? <FirstCard first={first} busy={busy} onConfirm={leave} onCancel={() => void cancelFirst()} /> : null}
        </div>
        <div className="actions">
          {error && phase === "connected" ? <p className="err" role="alert">{error}</p> : null}
          <button type="button" className="btn primary" onClick={leave}>Continue</button>
        </div>
      </section>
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

function Row({ n, done, waiting, title, detail }: { n?: number; done?: boolean; waiting?: boolean; title: ReactNode; detail?: string }) {
  return (
    <li className="bt-row">
      {done ? <span className="bt-num ok"><Icon name="check" /></span> : waiting ? <span className="bt-num waiting" /> : <span className="bt-num">{n}</span>}
      <span className="bt-text"><b>{title}</b>{detail ? <small>{detail}</small> : null}</span>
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
function LogCard({ payee, detail, amount, look, busy, buttons = true, onConfirm, onCancel }: {
  payee: string;
  detail: string;
  amount: string;
  look: Look;
  busy?: boolean;
  buttons?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  const live = Boolean(onConfirm);
  return (
    <div className="bt-card">
      <div className="bt-card-top">
        <span className="tile" style={tile(look.tone)}><Icon name={look.icon} /></span>
        <span className="bt-text"><b>{payee}</b><small>{detail}</small></span>
        <strong>{amount}</strong>
      </div>
      {buttons ? <div className="bt-card-buttons">
        {live ? (
          <>
            <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={onConfirm}>Confirm</button>
          </>
        ) : (
          <><span className="btn secondary">Cancel</span><span className="btn primary">Confirm</span></>
        )}
      </div> : null}
    </div>
  );
}

function FirstCard({ first, busy, onConfirm, onCancel }: { first: FirstText; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const type = first.direction === "in" ? "income" : "expense";
  const category = first.mode === "live" ? first.category : null;
  const plain = first.direction === "in" ? "Money in" : "Spent";
  return (
    <LogCard
      payee={first.payee || plain}
      detail={category ?? plain}
      amount={formatAmount(first.amount, first.currency)}
      look={categoryLook(category ?? "", type)}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/** The step outside onboarding: leaving it goes back to Settings. */
export function BalanceTextsOnly({ guide, linked = false }: {
  guide: GuideVersion;
  /** The shortcut opened Alfred with ?linked=1 after saving the key: open on Add Send to Alfred and check. */
  linked?: boolean;
}) {
  const router = useRouter();
  return (
    <div className="alfred-onboarding">
      <div className="stage">
        <BalanceTextsScreens active guide={guide} start={linked ? "shortcut" : "intro"} link={linked ? "linking" : "add"} onDone={() => router.push("/settings")} />
      </div>
    </div>
  );
}
