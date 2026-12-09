"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";

import { shortcutLinkUrl } from "@/lib/bank/shortcut-link";
import { HEALTH_FIX, TRIGGER_WORD, type AutomationHealth } from "@/lib/bank/automation-health";
import { loadVideo } from "@/lib/onboarding/guide-video";
import { comeBackTo, GUIDE_PICK_KEY, screenOf, SHORTCUT_EDITOR, SHORTCUT_ICLOUD, SHORTCUTS_GUIDES, TEXTS_SCREENS, textsStep, watchHealth, watchLinked, themed, type GuideFit, type GuideVersion, type ShortcutsGuide, type TextsPhase, type TextsScreen, type Theme } from "@/lib/onboarding/balance-texts";
import { Bot } from "./bot";
import { Icon } from "./parts";
import { NoticeCard } from "@/app/chat/notice-card";

export type { GuideFit, GuideVersion, TextsPhase };

/**
 * A new key, as the text the shortcut asks for on import ("Paste your Alfred key").
 * A plain request, not sendJson: a failure here must not block every other save on the page.
 */
async function createPaste(): Promise<string> {
  const response = await fetch("/api/bank/token", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: "{}" });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; paste?: unknown; error?: unknown; text?: unknown } | null;
  if (response.ok && body?.ok === true && typeof body.paste === "string") return body.paste;
  const said = typeof body?.text === "string" ? body.text : typeof body?.error === "string" ? body.error : "";
  throw new Error(said || "Alfred couldn't make your key. Try again.");
}

/** Puts text on the clipboard while the tap still counts: Safari takes a ClipboardItem whose text arrives later. */
async function copyWhenReady(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((value) => new Blob([value], { type: "text/plain" })) })]);
  } else {
    await navigator.clipboard.writeText(await text);
  }
}

/**
 * Copy my key: a new key on the clipboard, for the shortcut's one question when it is added ("Paste your Alfred key").
 * Call it straight from the tap, so the copy still counts as part of it.
 */
export async function copyKey(make: () => Promise<string> = createPaste): Promise<void> {
  const paste = make();
  await Promise.all([paste, copyWhenReady(paste)]);
}

/** Link to my account: runs the shortcut once, which sends Alfred the key it was given. Makes no new key. */
export function linkShortcut(back: string): void {
  window.location.href = comeBackTo(shortcutLinkUrl(), back, onHomeScreen());
}

/** Alfred is running as the app added to the Home Screen, not in a browser tab. */
export function onHomeScreen(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** Add the shortcut: Shortcuts' Add Shortcut sheet, from the iCloud link. */
export function openAddShortcut(): void {
  window.location.assign(SHORTCUT_ICLOUD.url);
}

/** Said on Link when Alfred turned the phone away: its shortcut has a key from before the last Copy my key, or it's an old shortcut. */
export const OLD_KEY_TEXT = "Your phone reached Alfred with an old key. Tap Add it again, copy your key, and paste it when Shortcuts asks. If Shortcuts offers Keep Both, choose Replace.";

/** The four things the setup needs, as the checklist names them before and after each is done. */
const TASKS = [
  { todo: "Copy your key", done: "Key copied" },
  { todo: "Add the shortcut", done: "Shortcut added" },
  { todo: "Link to your account", done: "Linked to your account" },
  { todo: "Turn on the automation", done: "Automation on" },
] as const;
/** `todo` on the intro, `now` for the step on screen, `next` for those after it. */
type TaskState = "todo" | "now" | "next" | "done";
type Checklist = readonly [TaskState, TaskState, TaskState, TaskState];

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
  const [health, setHealth] = useState<AutomationHealth>("waiting");

  const screen = screenOf(phase);
  const at = (id: TextsScreen) => active && screen === id;
  const screenClass = (id: TextsScreen) => (at(id) ? " on" : TEXTS_SCREENS.indexOf(id) < TEXTS_SCREENS.indexOf(screen) ? " off" : "");
  const shown = (id: TextsScreen) => ({ className: `screen bt${screenClass(id)}`, "aria-hidden": !at(id), inert: !at(id) });

  const copy = () => {
    setError("");
    setBusy(true);
    copyKey()
      .then(() => dispatch("copied"))
      .catch((failure) => setError(failure instanceof Error ? failure.message : "Alfred couldn't make your key. Try again."))
      .finally(() => setBusy(false));
  };

  const addShortcut = () => {
    openAddShortcut();
    window.setTimeout(() => dispatch("add"), 800);
  };

  const linkAccount = () => {
    setError("");
    dispatch("link");
    // The same place the shortcut used to open itself: the setup screen, on Step 2, checking.
    linkShortcut(`${window.location.origin}/onboarding/texts?linked=1`);
  };

  // Linking: the shortcut opens Alfred again once it has the key, so check until Alfred has heard from it, then go straight on.
  useEffect(() => {
    if (!active || phase !== "linking") return;
    // A minute's grace before now: the shortcut may have run just before this screen started checking.
    return watchLinked(() => dispatch("linked"), () => setError(OLD_KEY_TEXT), Date.now() - 60_000);
  }, [active, phase]);

  // The check: from the moment it shows, wait for a real text to come through the automation, saying what's wrong if
  // the phone tries and fails. A minute's grace, as in linking: the payment may have landed just before.
  useEffect(() => {
    if (!active || phase !== "check") return;
    return watchHealth((now) => {
      setHealth(now);
      if (now === "working") dispatch("heard");
    }, Date.now() - 60_000);
  }, [active, phase]);
  const problem = HEALTH_FIX[health];

  return (
    <>
      <section {...shown("intro")} aria-label="Log your balance texts">
        <div className="pad-top" />
        <div className="scroll">
          <h2>Want Alfred to log your balance texts for you?</h2>
          <BalanceTextsPicture />
          <TaskList tasks={["todo", "todo", "todo", "todo"]} />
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

      <section {...shown("copy")} aria-label="Copy your key">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 1 of 4</p>
          <h2>Copy your key</h2>
          <ShortcutTile />
          <TaskList tasks={["now", "next", "next", "next"]} />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" disabled={busy} aria-busy={busy} onClick={copy}>Copy my key</button>
          {error && screen === "copy" ? <p className="err" role="alert">{error}</p> : null}
        </div>
      </section>

      <section {...shown("add")} aria-label="Add Send to Alfred">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 2 of 4</p>
          <h2>Add Send to Alfred</h2>
          <ShortcutTile />
          <TaskList tasks={["done", "now", "next", "next"]} />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={addShortcut}>Add the shortcut</button>
        </div>
      </section>

      <section {...shown("link")} aria-label="Link to your account">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 3 of 4</p>
          <h2>Link to your account</h2>
          <ShortcutTile />
          <TaskList tasks={["done", "done", "now", "next"]} />
        </div>
        <div className="actions">
          {error && screen === "link" ? <p className="err" role="alert">{error}</p> : null}
          <button type="button" className="btn primary" disabled={busy} onClick={linkAccount}>Link to my account</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => dispatch("again")}>Add it again</button>
        </div>
      </section>

      <section {...shown("automation")} aria-label="Turn on the automation">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 4 of 4</p>
          <h2>Last step: turn on the automation</h2>
          <BalanceTextsPicture />
          <TaskList tasks={["done", "done", "done", "now"]} off />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => dispatch("show")}>Show me how</button>
        </div>
      </section>

      <section {...shown("video")} aria-label="How to turn on the automation">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 4 of 4</p>
          <h2>Turn on the automation</h2>
          <AutomationGuide fit={fit} shown={at("video")} />
          <MissedSteps />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => dispatch("watched")}>Done</button>
          <a className="btn secondary" href={SHORTCUT_EDITOR}>Open Shortcuts</a>
        </div>
      </section>

      <section {...shown("check")} aria-label="Check it works">
        <div className="pad-top" />
        <div className="scroll">
          <p className="bt-step">Step 4 of 4</p>
          <h2>Now try it with a payment</h2>
          <p className="bt-body">Send or receive any amount, even GH₵1. When its text arrives, Alfred will show it here.</p>
          {problem ? (
            <div className="bt-trust bt-problem" role="alert">
              <span className="bt-lock"><Icon name="info" /></span>
              <span className="bt-text"><b>{problem.title}</b><small>{problem.fix}</small></span>
            </div>
          ) : (
            <div className="bt-trust" role="status">
              <span className="bt-lock bt-waiting"><Icon name="hourglass" /></span>
              <span className="bt-text"><b>Waiting for your payment text</b><small>Keep this screen open, or come back to it after paying.</small></span>
            </div>
          )}
          <TaskList tasks={["done", "done", "done", "now"]} />
        </div>
        <div className="actions">
          {health === "old_key" ? <button type="button" className="btn primary" onClick={() => dispatch("again")}>Set it up again</button>
            : health === "no_text" ? <a className="btn primary" href={SHORTCUT_EDITOR}>Open Shortcuts</a>
            : <button type="button" className="btn primary" onClick={() => dispatch("show")}>Watch the video again</button>}
          <button type="button" className="btn secondary" onClick={onDone}>I’ll check later</button>
        </div>
      </section>

      <section {...shown("done")} aria-label="You’re all set">
        <div className="pad-top" />
        <div className="scroll">
          <h2>You’re all set</h2>
          <p className="bt-body">Your text came through. Alfred will log your payments automatically as their texts arrive.</p>
          <ShortcutTile />
          <TaskList tasks={["done", "done", "done", "done"]} />
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={onDone}>Done</button>
        </div>
      </section>
    </>
  );
}

/** The settings people most often miss in the video, said once more under it. */
const MISSED = [
  { title: `Texts containing “${TRIGGER_WORD}”`, detail: "Type it exactly. Every bank and MoMo payment text has it." },
  { title: "Runs without asking", detail: "Choose Run Immediately, or turn off Confirm Before Run. Otherwise nothing happens unless you tap a banner." },
  { title: "Send to Alfred gets the Message", detail: "Its input should say Shortcut Input, not be empty." },
] as const;

function MissedSteps() {
  return (
    <ol className="bt-list bt-missed" aria-label="Check these three">
      {MISSED.map((item, index) => (
        <li key={item.title} className="bt-row" data-state="now">
          <span className="bt-num">{index + 1}</span>
          <span className="bt-text"><b>{item.title}</b><small>{item.detail}</small></span>
        </li>
      ))}
    </ol>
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

/** The four tasks, each in its state. `off` says the automation isn't on yet beside the last one. */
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

const noSubscription = () => () => {};

const PICKS: { version: GuideVersion; label: string }[] = [{ version: "ios27", label: "iOS 27" }, { version: "automation-tab", label: "iOS 26 or earlier" }];

/**
 * The video for this iPhone's iOS. When its browser hides the version, they pick it once (kept on this device)
 * and can switch, since iOS 27 turns the automation on in a different place.
 */
export function AutomationGuide({ fit, shown }: { fit: GuideFit; shown: boolean }) {
  const kept = useSyncExternalStore(noSubscription, () => window.localStorage.getItem(GUIDE_PICK_KEY), () => null);
  const [chosen, setPicked] = useState<GuideVersion | null>(null);
  const picked = chosen ?? (kept === "ios27" || kept === "automation-tab" ? kept : null);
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

/** Where the player is: nothing yet, fetching the file, playing, paused, or the file wouldn't load. */
type VideoState = "idle" | "loading" | "playing" | "paused" | "failed";

/**
 * Plays from memory: the visible theme's file is fetched whole as soon as the screen shows (see loadVideo), so a
 * tap plays at once. A tap before it's ready waits for it; if iOS then won't start without a fresh tap (Low Power
 * Mode), Play shows again. If the file can't load, the still stays with Try again, and nothing else on the screen waits on it.
 */
export function GuideVideo({ guide, shown }: { guide: ShortcutsGuide; shown: boolean }) {
  const videos = useRef(new Set<HTMLVideoElement>());
  const [state, setState] = useState<VideoState>("idle");
  // Until it first plays, the still underneath shows; iOS draws nothing for a video it hasn't loaded.
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState({ at: 0, length: 0 });
  // Both versions are on the page; the other theme's is hidden.
  const visible = () => [...videos.current].find((video) => video.offsetParent) ?? null;

  /** The visible video with its file in memory, fetched now if it isn't yet. */
  const ready = async (video: HTMLVideoElement) => {
    if (video.getAttribute("src")) return video;
    const blob = await loadVideo(video.dataset.file ?? "");
    if (!video.getAttribute("src")) video.src = URL.createObjectURL(blob);
    return video;
  };

  useEffect(() => {
    if (!shown) {
      for (const video of videos.current) video.pause();
      return;
    }
    // Fetch it while they read the screen, so Play doesn't wait. A failure here waits for their tap to say so.
    const video = visible();
    if (video) void ready(video).catch(() => undefined);
  }, [shown]);

  const play = (video: HTMLVideoElement) =>
    video.play().catch((error: unknown) => {
      // iOS wants a tap of its own (Low Power Mode): Play shows again, and that tap starts it.
      setState(error instanceof DOMException && error.name === "NotAllowedError" ? "paused" : "failed");
    });

  const toggle = () => {
    const video = visible();
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    // Already in memory: play inside the tap, which iOS always allows.
    if (video.getAttribute("src")) {
      void play(video);
      return;
    }
    setState("loading");
    ready(video).then(play, () => setState("failed"));
  };

  const retry = () => {
    for (const video of videos.current) {
      if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
      video.removeAttribute("src");
      video.load();
    }
    toggle();
  };

  const seek = (at: number) => {
    for (const video of videos.current) moveTo(video, at);
    setStarted(true);
    setTime((now) => ({ ...now, at }));
  };
  const timed = useCallback((video: HTMLVideoElement) => setTime({ at: video.currentTime, length: video.duration || 0 }), []);
  // Its length may have loaded before the page could listen for it. Its memory copy goes with it.
  const keep = useCallback((video: HTMLVideoElement) => {
    videos.current.add(video);
    if (video.readyState > 0) timed(video);
    return () => {
      videos.current.delete(video);
      if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
    };
  }, [timed]);

  return (
    <div className="bt-player">
      <div className={guide.video ? "bt-phone video" : "bt-phone"}>
        {guide.video ? THEMES.map((theme) => (
          // eslint-disable-next-line @next/next/no-img-element -- iOS loads a video's poster without staging's cookie; the page loads this with it
          <img key={`still-${theme}`} className={`bt-${theme}`} src={themed(guide.poster, theme)} alt="" aria-hidden="true" />
        )) : null}
        {guide.video ? THEMES.map((theme) => (
          <video
            key={theme}
            ref={keep}
            className={`bt-${theme}`}
            data-file={themed(guide.video!, theme)}
            style={started ? undefined : { opacity: 0 }}
            muted
            loop
            playsInline
            preload="none"
            aria-label="Turning on the automation in Shortcuts"
            onClick={toggle}
            onPlaying={() => { setState("playing"); setStarted(true); }}
            onPause={() => setState((now) => (now === "failed" ? now : "paused"))}
            onError={(event) => { if (event.currentTarget.getAttribute("src")) setState("failed"); }}
            onLoadedMetadata={(event) => timed(event.currentTarget)}
            onTimeUpdate={(event) => timed(event.currentTarget)}
          />
        )) : THEMES.map((theme) => (
          // eslint-disable-next-line @next/next/no-img-element -- a fixed drawing in /public, already sized for phones
          <img key={theme} className={`bt-${theme}`} src={themed(guide.poster, theme)} alt="The Shortcuts app" width={224} height={501} />
        ))}
        {!guide.video ? <span className="bt-play" aria-hidden="true"><PlayMark /></span>
          : state === "failed" ? (
            <div className="bt-video-failed" role="alert">
              <p>The video didn’t load.</p>
              <button type="button" className="bt-retry" onClick={retry}>Try again</button>
            </div>
          )
          : state === "playing" ? null
          : <button type="button" className="bt-play" aria-label={state === "loading" ? "Loading the video" : "Play"} aria-busy={state === "loading"} disabled={state === "loading"} onClick={toggle}>{state === "loading" ? <span className="bt-spin" aria-hidden="true" /> : <PlayMark />}</button>}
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

/** A fictional MoMo payment, as Chat shows it once Alfred has logged it. */
const EXAMPLE: Parameters<typeof NoticeCard>[0]["message"] = {
  text: "",
  createdAt: "2026-12-07T13:14:00.000Z",
  notice: { source: "momo", direction: "out", amount: "45.00", currency: "GHS", party: "Chop Bar", at: "2026-12-07T13:14:00.000Z" },
  receipts: [{ item: "Chop Bar", category: "Eating out", amount: "45.00", currency: "GHS", date: "2026-12-07", transactionId: "00000000-0000-4000-8000-000000000045" }],
};

/** A MoMo text turning into the card Chat shows for it: logged straight away, nothing to confirm. */
export function BalanceTextsPicture() {
  return (
    <div className="bt-picture">
      <div className="bt-hero bt-preview" aria-hidden="true">
        <div className="bt-sms"><b>MoMo</b><span>Payment of GHS 45.00 to CHOP BAR. Balance GHS 312.40</span></div>
        <Icon name="caret-down" className="i bt-down" />
        <NoticeCard message={EXAMPLE} />
      </div>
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
