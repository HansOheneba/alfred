"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { BusyLabel } from "@/app/components/status";
import { Bot } from "@/app/onboarding/bot";
import "@/app/onboarding/onboarding.css";
import { logAgainHref, type LikelySpend } from "@/lib/reminders/comeback";

export type Pending = {
  slot: string; name: string; time: string; text: string; strength: "gentle" | "persistent" | "wont_let_go";
  stats?: { loggedToday: string | null; daysCheckedIn: number; usual: LikelySpend[] };
};

/** Opens the chat with "I spent " already typed, ready for the amount. */
export const LOG_SOMETHING = `/chat?question=${encodeURIComponent("I spent ")}`;

const seenKey = (ownerId: string, pending: Pending) => `alfred-checkin-seen:${ownerId}:${new Date().toDateString()}:${pending.slot}`;
const badge = (on: boolean) => {
  try {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    void (on ? nav.setAppBadge?.(1) : nav.clearAppBadge?.())?.catch(() => undefined);
  } catch { /* Not every browser has a badge. */ }
};

/**
 * Whether to take over the screen. A tap on a Won't let go notification always
 * shows it, even if they put it aside earlier in this visit.
 */
export function takeoverFor(pending: Pending | null, state: { seen: boolean; fromNotification: boolean }): Pending | null {
  if (pending?.strength !== "wont_let_go") return null;
  return state.fromNotification || !state.seen ? pending : null;
}

/**
 * Keeps the home-screen badge in step with unanswered check-ins, and for people
 * who chose "won't let go", takes over the screen at the check-in's time until
 * they log, write to Alfred or say there's nothing to log.
 */
export function CheckinTakeover({ ownerId }: { ownerId?: string }) {
  const [pending, setPending] = useState<Pending | null>(null);
  /** What they tapped, while the chat it opens loads: "nothing", or a usual spend's words. */
  const [leaving, setLeaving] = useState<string | null>(null);

  useEffect(() => {
    if (!ownerId) return;
    let live = true;
    // Opened from a Won't let go notification: show it right away, then tidy the address.
    let fromNotification = new URLSearchParams(window.location.search).get("checkin") === "open";
    const tidyAddress = () => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("checkin")) return;
      url.searchParams.delete("checkin");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    };
    const check = async () => {
      if (!fromNotification && document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/checkins", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { ok?: boolean; pending?: Pending | null };
        if (!live || !body.ok) return;
        badge(Boolean(body.pending));
        let seen = false;
        try {
          // A tap on the notification brings it back until they answer it.
          if (fromNotification && body.pending) sessionStorage.removeItem(seenKey(ownerId, body.pending));
          seen = Boolean(body.pending && sessionStorage.getItem(seenKey(ownerId, body.pending)));
        } catch { /* Show it. */ }
        setPending(takeoverFor(body.pending ?? null, { seen, fromNotification }));
        if (fromNotification) { fromNotification = false; tidyAddress(); }
      } catch { /* Offline: try again next time the app comes forward. */ }
    };
    void check();
    // Checks each minute while the app is open, so a check-in takes over right on time.
    const timer = window.setInterval(() => void check(), 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [ownerId]);

  if (!pending || !ownerId) return null;

  const markSeen = () => {
    try { sessionStorage.setItem(seenKey(ownerId, pending), "1"); } catch { /* It may show again. */ }
  };
  const logNow = () => { markSeen(); setPending(null); };
  // Alfred answers in the chat. A full load reads the new messages even when Chat is already open,
  // and keeps this shell free of the app router (it also renders outside it). The screen stays up,
  // its button spinning, until the chat replaces the page.
  const openChat = (href: string) => window.location.assign(href);
  const nothing = async () => {
    setLeaving("nothing");
    const response = await fetch("/api/checkins", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer: "nothing", chat: true }) }).catch(() => null);
    if (response?.ok) { badge(false); openChat("/chat"); }
    else setLeaving(null);
  };
  // A usual spend goes to Alfred in chat like anything they type, so it gets its Confirm card; nothing is saved from here.
  const usual = (say: string) => { markSeen(); setLeaving(say); openChat(logAgainHref(say)); };

  return <CheckinScreen pending={pending} leaving={leaving} onSomethingElse={logNow} onUsual={usual} onNothing={() => void nothing()} />;
}

/** The full-screen check-in itself, as the design shows it. */
export function CheckinScreen({ pending, leaving = null, onSomethingElse, onUsual, onNothing }: {
  pending: Pending;
  /** The answer on its way to the chat: "nothing", or a usual spend's words. */
  leaving?: string | null;
  onSomethingElse?: () => void;
  onUsual?: (say: string) => void;
  onNothing?: () => void;
}) {
  const somethingElse = useRef<HTMLAnchorElement>(null);
  useEffect(() => { somethingElse.current?.focus(); }, []);
  const stats = pending.stats;
  return (
    <div className="alfred-onboarding alfred-takeover" role="alertdialog" aria-modal="true" aria-labelledby="alfred-takeover-name" aria-describedby="alfred-takeover-text">
      <div className="k" id="alfred-takeover-name">{pending.name}</div>
      <div className="time">{pending.time}</div>
      <p className="sr-only" id="alfred-takeover-text">{pending.text}</p>
      <div className="halo"><Bot size={96} float /></div>
      {stats ? (
        <div className="stats">
          <div className="stat"><span>Logged today</span><strong>{stats.loggedToday ?? "Nothing yet"}</strong></div>
          <div className="stat"><span>Days checked in</span><strong>{stats.daysCheckedIn}</strong></div>
        </div>
      ) : null}
      {stats?.usual.length ? (
        <div className="usual" role="group" aria-labelledby="alfred-takeover-usual">
          <div className="usual-k" id="alfred-takeover-usual">Usually around now</div>
          <div className="chips">
            {stats.usual.map((item) => <button key={item.say} type="button" className="chip" disabled={leaving !== null} aria-busy={leaving === item.say} onClick={() => onUsual?.(item.say)}><BusyLabel busy={leaving === item.say}>{item.label}</BusyLabel></button>)}
          </div>
        </div>
      ) : null}
      <Link ref={somethingElse} href={LOG_SOMETHING} className="btn go" onClick={onSomethingElse}>Something else</Link>
      <button type="button" className="btn quiet" disabled={leaving !== null} aria-busy={leaving === "nothing"} onClick={onNothing}><BusyLabel busy={leaving === "nothing"}>Nothing today</BusyLabel></button>
    </div>
  );
}
