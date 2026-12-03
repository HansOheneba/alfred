"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Bot } from "@/app/onboarding/bot";
import "@/app/onboarding/onboarding.css";

type Pending = { slot: string; name: string; time: string; text: string; strength: "gentle" | "persistent" | "wont_let_go" };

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
  const [saving, setSaving] = useState(false);
  const logButton = useRef<HTMLAnchorElement>(null);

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

  useEffect(() => { if (pending) logButton.current?.focus(); }, [pending]);

  if (!pending || !ownerId) return null;

  const logNow = () => {
    try { sessionStorage.setItem(seenKey(ownerId, pending), "1"); } catch { /* It may show again. */ }
    setPending(null);
  };
  const nothing = async () => {
    setSaving(true);
    try {
      const response = await fetch("/api/checkins", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer: "nothing", chat: true }) });
      // Alfred answers in the chat, with a look at their spending. A full load reads the new messages even
      // when Chat is already open, and keeps this shell free of the app router (it also renders outside it).
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (response.ok) { badge(false); setPending(null); window.location.assign("/chat"); }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="alfred-onboarding alfred-takeover" role="alertdialog" aria-modal="true" aria-labelledby="alfred-takeover-name" aria-describedby="alfred-takeover-text">
      <Bot size={96} float />
      <div className="k" id="alfred-takeover-name">{pending.name}</div>
      <div className="time">{pending.time}</div>
      <p id="alfred-takeover-text">{pending.text}</p>
      <Link ref={logButton} href={LOG_SOMETHING} className="btn go" onClick={logNow}>Log now</Link>
      <button type="button" className="btn quiet" disabled={saving} onClick={() => void nothing()}>{saving ? "Saving…" : "Nothing to log"}</button>
    </div>
  );
}
