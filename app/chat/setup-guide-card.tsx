"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";

import { AutomationGuide, BalanceTextsPicture, addShortcutWithKey, linkShortcut, ShortcutTile } from "@/app/onboarding/balance-texts";
import "@/app/onboarding/onboarding.css";
import "@/app/components/something-new.css";
import { ANNOUNCEMENTS } from "@/lib/announcements/catalog";
import { comeBackTo, SHORTCUT_EDITOR, shortcutsGuideFor, watchLinked } from "@/lib/onboarding/balance-texts";
import { SETUP_CARDS, type SetupMove, type SetupStep } from "@/lib/onboarding/chat-setup";

/** Moves the walkthrough on. A tap on a card that has moved on still counts: Chat then shows where it is. */
export async function sendSetupStep(step: SetupMove, request: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await request("/api/onboarding/texts/chat-step", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ step }) });
    return response.ok || response.status === 409;
  } catch {
    return false;
  }
}

const noSubscription = () => () => undefined;

/** The video that matches this iPhone's iOS, as the setup screen picks it. */
function AutomationVideo() {
  const fit = useSyncExternalStore(noSubscription, () => shortcutsGuideFor(navigator.userAgent), () => "unsure" as const);
  // An earlier card still plays when they scroll back to it.
  return <AutomationGuide fit={fit} shown />;
}

/** Each card's picture, the same as its setup screen's. */
const PICTURES: Record<SetupStep, (live: boolean) => ReactNode> = {
  offer: () => <BalanceTextsPicture />,
  add: () => <div className="bt-picture"><ShortcutTile /></div>,
  link: () => <div className="bt-picture"><ShortcutTile /></div>,
  automation: () => <div className="bt-picture"><AutomationVideo /></div>,
  done: () => null,
};

type Moving = "open" | "busy" | "moved" | "failed";

/** Saves a tap; the card's buttons stay off once it has moved on, until Chat shows the next card. */
function useMove(onMoved?: () => void) {
  const [state, setState] = useState<Moving>("open");
  const move = async (step: SetupMove) => {
    setState("busy");
    const saved = await sendSetupStep(step);
    setState(saved ? "moved" : "failed");
    if (saved) onMoved?.();
  };
  return { state, waiting: state === "busy" || state === "moved", move };
}

function Buttons({ label, state, children }: { label: string; state: Moving; children: ReactNode }) {
  return (
    <div className="alfred-something-new-chips" role="group" aria-label={label}>
      {children}
      {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That couldn’t be saved. Try again.</p> : null}
    </div>
  );
}

type ActionsProps = { onMoved?: () => void };

function OfferActions({ onMoved }: ActionsProps) {
  const { state, waiting, move } = useMove(onMoved);
  return (
    <Buttons label="Set up automated logging" state={state}>
      <button type="button" className="alfred-chat-answer-chip" data-kind="suggested" disabled={waiting} onClick={() => void move("add")}>Set it up for me</button>
      <Link className="alfred-chat-answer-chip" href={ANNOUNCEMENTS["balance-texts"].href}>Set it up in Settings</Link>
    </Buttons>
  );
}

function AddActions({ onMoved }: ActionsProps) {
  const { state, waiting, move } = useMove(onMoved);
  const [added, setAdded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const add = () => {
    setError("");
    setAdding(true);
    addShortcutWithKey()
      .then(() => setAdded(true))
      .catch((failure) => setError(failure instanceof Error ? failure.message : "Alfred couldn’t make your key. Try again."))
      .finally(() => setAdding(false));
  };
  return (
    <Buttons label={SETUP_CARDS.add.title} state={state}>
      <button type="button" className="alfred-chat-answer-chip" data-kind={added ? undefined : "suggested"} disabled={adding} aria-busy={adding} onClick={add}>Add the shortcut</button>
      {added ? <button type="button" className="alfred-chat-answer-chip" data-kind="suggested" disabled={waiting} onClick={() => void move("link")}>I’ve added it</button> : null}
      {error ? <p className="alfred-production-chat-notSaved" role="alert">{error}</p> : null}
    </Buttons>
  );
}

function LinkActions({ onMoved }: ActionsProps) {
  const { state, move } = useMove(onMoved);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const linked = useEffectEvent(() => void move("automation"));
  // While this card is on screen, Alfred listens for the shortcut and moves on by itself once it checks in.
  useEffect(() => watchLinked(linked), []);
  const link = () => {
    setError("");
    linkShortcut(window.location.href);
  };
  const addAgain = () => {
    setError("");
    setAdding(true);
    addShortcutWithKey()
      .catch((failure) => setError(failure instanceof Error ? failure.message : "Alfred couldn’t make your key. Try again."))
      .finally(() => setAdding(false));
  };
  return (
    <Buttons label={SETUP_CARDS.link.title} state={state}>
      <button type="button" className="alfred-chat-answer-chip" data-kind="suggested" onClick={link}>Link to my account</button>
      <button type="button" className="alfred-chat-answer-chip" disabled={adding} aria-busy={adding} onClick={addAgain}>Add it again</button>
      {error ? <p className="alfred-production-chat-notSaved" role="alert">{error}</p> : null}
    </Buttons>
  );
}

function AutomationActions({ onMoved }: ActionsProps) {
  const { state, waiting, move } = useMove(onMoved);
  return (
    <Buttons label={SETUP_CARDS.automation.title} state={state}>
      <button type="button" className="alfred-chat-answer-chip" data-kind="suggested" disabled={waiting} onClick={() => void move("done")}>Done</button>
      <a className="alfred-chat-answer-chip" href={SHORTCUT_EDITOR}>Open Shortcuts</a>
    </Buttons>
  );
}

const ACTIONS: Record<SetupStep, ComponentType<ActionsProps> | null> = {
  offer: OfferActions,
  add: AddActions,
  link: LinkActions,
  automation: AutomationActions,
  done: null,
};

/**
 * One card of setting up automated logging in Chat, styled like the announcement card: the step count,
 * the title, Alfred's words, the setup screen's picture, then its buttons. Only the newest card (`live`)
 * has buttons. The offer shows Alfred's own words, which may start with a fix for where they got stuck.
 */
export function SetupGuideCard({ step, text, live, onMoved }: { step: SetupStep; text: string; live: boolean; onMoved?: () => void }) {
  const card = step === "offer" ? null : SETUP_CARDS[step];
  const words = card ? (card.words ? [card.words] : []) : text.split(/\n{2,}/);
  const Actions = live ? ACTIONS[step] : null;
  return (
    <section className="alfred-something-new-chat alfred-setup-guide" data-step={step} aria-label={card?.title ?? "Set up automated logging"}>
      {card?.count ? <span className="alfred-something-new-pill">{card.count}</span> : null}
      {card ? <h2>{card.title}</h2> : null}
      {words.map((line, index) => <p key={index}>{line}</p>)}
      {PICTURES[step](live)}
      {Actions ? <Actions onMoved={onMoved} /> : null}
    </section>
  );
}
