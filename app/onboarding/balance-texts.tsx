"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState, type ComponentProps, type CSSProperties } from "react";

import { categoryLook } from "@/app/components/category-look";
import { sendJson } from "@/app/components/ui";
import { comeBackTo, GUIDE_PICK_KEY, screenOf, shortcutFileHref, shortcutIcloudUrl, SHORTCUT_EDITOR, SHORTCUTS_GUIDES, TEXTS_SCREENS, textsStep, watchLinked, themed, type GuideFit, type GuideVersion, type ShortcutsGuide, type TextsPhase, type TextsScreen, type Theme } from "@/lib/onboarding/balance-texts";
import { Bot } from "./bot";
import { Icon, tile } from "./parts";
import type { IconName } from "./icons";

export type { GuideFit, GuideVersion, TextsPhase };

/** A new key, and the Link to my account address that hands it to the shortcut. Only the address is kept. */
const createLink = () => sendJson<{ link: string }>("/api/bank/token", "POST", {}).then((result) => result.link);

/**
 * Link to my account's address, made once when the shortcut is added so the tap can open Shortcuts
 * straight away. Each new key replaces the last, so it's made again only after a failure.
 */
export function linkMaker(): () => Promise<string> {
  let made: Promise<string> | null = null;
  return () => {
    if (!made) {
      const next = createLink();
      made = next;
      next.catch(() => { if (made === next) made = null; });
    }
    return made;
  };
}

/** Alfred is running as the app added to the Home Screen, not in a browser tab. */
export function onHomeScreen(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** Add the shortcut: this host's iCloud link where it has one, else the file (through Safari from other iPhone browsers). */
export function openAddShortcut(): void {
  window.location.assign(shortcutIcloudUrl(window.location.host) ?? shortcutFileHref(window.location.origin, { userAgent: navigator.userAgent, standalone: onHomeScreen() }));
}

/** The three things the setup needs, as the checklist names them before and after each is done. */
const TASKS = [
  { todo: "Add the shortcut", done: "Shortcut added" },
  { todo: "Link to your account", done: "Linked to your account" },
  { todo: "Turn on the automation", done: "Automation on" },
] as const;
/** `todo` on the intro, `now` for the step on screen, `next` for those after it. */
type TaskState = "todo" | "now" | "next" | "done";
type Checklist = readonly [TaskState, TaskState, TaskState];

/** "Connect balance texts", iPhone only: add the Send to Alfred shortcut, link it to the account, then turn on one Message automation. */
export function BalanceTextsScreens({ active, guide: fit, start = "intro", onDone }: {
  active: boolean;
  /** The video that matches this iPhone's iOS. */
  guide: GuideFit;
  /** Where to open: `linking` when the shortcut has just come back with ?linked=1, a later screen in the design preview. */
  start?: TextsPhase;
  onDone: () => void;
}) {
  const [phase, dispatch] = useReducer(textsStep, start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkNow] = useState(linkMaker);

  const screen = screenOf(phase);
  const at = (id: TextsScreen) => active && screen === id;
  const screenClass = (id: TextsScreen) => (at(id) ? " on" : TEXTS_SCREENS.indexOf(id) < TEXTS_SCREENS.indexOf(screen) ? " off" : "");
  const shown = (id: TextsScreen) => ({ className: `screen bt${screenClass(id)}`, "aria-hidden": !at(id), inert: !at(id) });

  const addShortcut = () => {
    setError("");
    linkNow().catch(() => undefined);
    openAddShortcut();
    window.setTimeout(() => dispatch("add"), 800);
  };

  const linkAccount = async () => {
    setError("");
    setBusy(true);
    try {
      const url = await linkNow();
      dispatch("link");
      // The same place the shortcut used to open itself: the setup screen, on Step 2, checking.
      window.location.href = comeBackTo(url, `${window.location.origin}/onboarding/texts?linked=1`, onHomeScreen());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Alfred couldn't link your shortcut. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // Linking: the shortcut opens Alfred again once it has the key, so check until Alfred has heard from it, then go straight on.
  useEffect(() => {
    if (!active || phase !== "linking") return;
    return watchLinked(() => dispatch("linked"));
  }, [active, phase]);

  return (
    <>
      <section {...shown("intro")} aria-label="Log your balance texts">
        <div className="pad-top" />
        <div className="scroll">
          <h2>Want Alfred to log your balance texts for you?</h2>
          <BalanceTextsPicture />
          <TaskList tasks={["todo", "todo", "todo"]} />
          <div className="bt-trust">
            <span className="bt-lock"><Icon name="lock" /></span>
            <span className="bt-text"><b>Only payment texts reach Alfred.</b><small>Codes, chats and everything else stay on your phone.</small></span>
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => dispatch("start")}>Set it up</button>
          <button type="button" className="btn secondary" onClick={onDone}>Not now</button>
        </div>
      </section>

      <section {...shown("add")} aria-label="Add Send to Alfred">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 1 of 3</p>
          <h2>Add Send to Alfred</h2>
          <ShortcutTile />
          <TaskList tasks={["now", "next", "next"]} />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={addShortcut}>Add the shortcut</button>
        </div>
      </section>

      <section {...shown("link")} aria-label="Link to your account">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 2 of 3</p>
          <h2>Link to your account</h2>
          <ShortcutTile />
          <TaskList tasks={["done", "now", "next"]} />
        </div>
        <div className="actions">
          {error && screen === "link" ? <p className="err" role="alert">{error}</p> : null}
          <button type="button" className="btn primary" disabled={busy} onClick={() => void linkAccount()}>Link to my account</button>
          <button type="button" className="btn secondary" onClick={addShortcut}>Add it again</button>
        </div>
      </section>

      <section {...shown("automation")} aria-label="Turn on the automation">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 3 of 3</p>
          <h2>Last step: turn on the automation</h2>
          <BalanceTextsPicture />
          <TaskList tasks={["done", "done", "now"]} off />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => dispatch("show")}>Show me how</button>
        </div>
      </section>

      <section {...shown("video")} aria-label="How to turn on the automation">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 3 of 3</p>
          <h2>Turn on the automation</h2>
          <AutomationGuide fit={fit} shown={at("video")} />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => dispatch("watched")}>Done</button>
          <a className="btn secondary" href={SHORTCUT_EDITOR}>Open Shortcuts</a>
        </div>
      </section>

      <section {...shown("done")} aria-label="You’re all set">
        <div className="pad-top" />
        <div className="scroll">
          <h2>You’re all set</h2>
          <p className="bt-body">Alfred will log your payments automatically as their texts arrive.</p>
          <ShortcutTile />
          <TaskList tasks={["done", "done", "done"]} />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={onDone}>Done</button>
        </div>
      </section>
    </>
  );
}

/** The shortcut as the Shortcuts app shows it: Alfred's tile and its name. */
export function ShortcutTile() {
  return (
    <div className="bt-sheet" aria-hidden="true">
      <span className="bt-app"><Bot size={52} /></span>
      <b>Send to Alfred</b>
    </div>
  );
}

/** The three tasks, each in its state. `off` says the automation isn't on yet beside the last one. */
function TaskList({ tasks, off = false }: { tasks: Checklist; off?: boolean }) {
  return (
    <ol className="bt-list">
      {TASKS.map((task, index) => {
        const state = tasks[index];
        return (
          <li key={task.todo} className="bt-row" data-state={state} aria-current={state === "now" ? "step" : undefined}>
            <span className="bt-num">{state === "done" ? <Icon name="check" /> : index + 1}</span>
            <span className="bt-text"><b>{state === "done" ? task.done : task.todo}</b></span>
            {off && index === TASKS.length - 1 ? <span className="bt-value">Off</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

const THEMES: readonly Theme[] = ["light", "dark"];
const moveTo = (video: HTMLVideoElement, at: number) => { video.currentTime = at; };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * Turning on the automation, in a phone. The video in the theme's version starts on Play and loops; tapping it
 * pauses, and the bar under the phone shows and moves its place. With no video yet, only its still shows.
 */
/** A play triangle whose centre of mass sits on the circle's centre, so it looks centred. */
function PlayMark() {
  return <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.2v11.6a.8.8 0 0 0 1.2.7l8.9-5.8a.8.8 0 0 0 0-1.4l-8.9-5.8a.8.8 0 0 0-1.2.7z" fill="currentColor" /></svg>;
}

const PICKS: { version: GuideVersion; label: string }[] = [{ version: "ios27", label: "iOS 27" }, { version: "automation-tab", label: "iOS 26 or earlier" }];

/**
 * The video for this iPhone's iOS. When its browser hides the version, they pick it once (kept on this device)
 * and can switch, since iOS 27 turns the automation on in a different place.
 */
export function AutomationGuide({ fit, shown }: { fit: GuideFit; shown: boolean }) {
  const [picked, setPicked] = useState<GuideVersion | null>(null);
  useEffect(() => {
    if (fit !== "unsure") return;
    const kept = window.localStorage.getItem(GUIDE_PICK_KEY);
    if (kept === "ios27" || kept === "automation-tab") setPicked(kept);
  }, [fit]);
  if (fit !== "unsure") return <GuideVideo guide={SHORTCUTS_GUIDES[fit]} shown={shown} />;
  const pick = (version: GuideVersion) => {
    window.localStorage.setItem(GUIDE_PICK_KEY, version);
    setPicked(version);
  };
  return (
    <div className="bt-guide-pick">
      <div className="bt-pick" role="radiogroup" aria-label="Which iOS is your iPhone on?">
        {picked ? null : <p>Which iOS is your iPhone on?</p>}
        <div className="bt-pick-options">
          {PICKS.map(({ version, label }) => (
            <button key={version} type="button" role="radio" aria-checked={picked === version} onClick={() => pick(version)}>{label}</button>
          ))}
        </div>
      </div>
      {picked ? <GuideVideo key={picked} guide={SHORTCUTS_GUIDES[picked]} shown={shown} /> : null}
    </div>
  );
}

/**
 * The video's file, fetched by the page once they tap Play, so opening Chat or a setup screen downloads nothing.
 * On staging every file is behind its sign-in cookie, and iOS loads a video's src without the page's cookies.
 */
function useVideoFile(path: string, theme: Theme, wanted: boolean): string {
  const [file, setFile] = useState<string | null>(null);
  useEffect(() => {
    // Only the version the page shows, so a phone downloads one video, not both.
    const onScreen = (document.documentElement.dataset.theme === "dark" ? "dark" : "light") === theme;
    if (!wanted || file || !onScreen) return;
    let gone = false;
    fetch(path, { credentials: "same-origin" })
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
      .then((blob) => { if (!gone) setFile(URL.createObjectURL(blob)); })
      .catch(() => undefined);
    return () => { gone = true; };
  }, [path, theme, wanted, file]);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file); }, [file]);
  return file ?? path;
}

function ThemedVideo({ path, theme, wanted, ...rest }: { path: string; theme: Theme; wanted: boolean } & Omit<ComponentProps<"video">, "src">) {
  return <video {...rest} src={useVideoFile(path, theme, wanted)} />;
}

export function GuideVideo({ guide, shown }: { guide: ShortcutsGuide; shown: boolean }) {
  const videos = useRef(new Set<HTMLVideoElement>());
  const [playing, setPlaying] = useState(false);
  // Until it first plays, the still underneath shows; iOS draws nothing for a video it hasn't loaded.
  const [started, setStarted] = useState(false);
  // The first Play fetches the file; it starts on its own once it arrives.
  const [wanted, setWanted] = useState(false);
  const [time, setTime] = useState({ at: 0, length: 0 });
  // Both versions are on the page; the other theme's is hidden.
  const visible = () => [...videos.current].find((video) => video.offsetParent) ?? null;

  useEffect(() => {
    if (!shown) for (const video of videos.current) video.pause();
  }, [shown]);

  const toggle = () => {
    const video = visible();
    if (!video) return;
    if (!wanted) return setWanted(true);
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };
  const seek = (at: number) => {
    for (const video of videos.current) moveTo(video, at);
    setStarted(true);
    setTime((now) => ({ ...now, at }));
  };
  const timed = useCallback((video: HTMLVideoElement) => setTime({ at: video.currentTime, length: video.duration || 0 }), []);
  // Its length may have loaded before the page could listen for it.
  const keep = useCallback((video: HTMLVideoElement) => {
    videos.current.add(video);
    if (video.readyState > 0) timed(video);
    return () => { videos.current.delete(video); };
  }, [timed]);

  return (
    <div className="bt-player">
      <div className={guide.video ? "bt-phone video" : "bt-phone"}>
        {guide.video ? THEMES.map((theme) => (
          // eslint-disable-next-line @next/next/no-img-element -- iOS loads a video's poster without staging's cookie; the page loads this with it
          <img key={`still-${theme}`} className={`bt-${theme}`} src={themed(guide.poster, theme)} alt="" aria-hidden="true" />
        )) : null}
        {guide.video ? THEMES.map((theme) => (
          <ThemedVideo
            key={theme}
            ref={keep}
            className={`bt-${theme}`}
            path={themed(guide.video!, theme)}
            theme={theme}
            wanted={wanted}
            style={started ? undefined : { opacity: 0 }}
            muted
            loop
            playsInline
            preload={wanted ? "auto" : "none"}
            autoPlay={wanted}
            aria-label="Turning on the automation in Shortcuts"
            onClick={toggle}
            onPlay={() => { setPlaying(true); setStarted(true); }}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(event) => timed(event.currentTarget)}
            onTimeUpdate={(event) => timed(event.currentTarget)}
          />
        )) : THEMES.map((theme) => (
          // eslint-disable-next-line @next/next/no-img-element -- a fixed drawing in /public, already sized for phones
          <img key={theme} className={`bt-${theme}`} src={themed(guide.poster, theme)} alt="The Shortcuts app" width={224} height={501} />
        ))}
        {playing ? null : guide.video
          ? <button type="button" className="bt-play" aria-label="Play" onClick={toggle}><PlayMark /></button>
          : <span className="bt-play" aria-hidden="true"><PlayMark /></span>}
      </div>
      {guide.video ? (
        // Kept in place but unseen until the video has said how long it is.
        <div className="bt-scrub" style={time.length ? undefined : { visibility: "hidden" }}>
          <span>{clock(time.at)}</span>
          <input
            type="range"
            min={0}
            max={time.length || 1}
            step={0.1}
            value={time.at}
            aria-label="Place in the video"
            style={{ "--played": `${time.length ? (time.at / time.length) * 100 : 0}%` } as CSSProperties}
            onChange={(event) => seek(Number(event.target.value))}
          />
          <span>{clock(time.length)}</span>
        </div>
      ) : null}
    </div>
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
 * so each new visit starts over (keyed on bfcacheId), while Back still returns to the same screen.
 */
export function BalanceTextsOnly({ guide, start = "intro" }: {
  guide: GuideFit;
  /** `add` from Set it up on Home; `linking` when the shortcut opened Alfred with ?linked=1 after saving the key. */
  start?: TextsPhase;
}) {
  const router = useRouter();
  return (
    <div className="alfred-onboarding">
      <div className="stage">
        <BalanceTextsScreens key={router.bfcacheId} active guide={guide} start={start} onDone={() => router.push("/settings?open=automated-logging")} />
      </div>
    </div>
  );
}
