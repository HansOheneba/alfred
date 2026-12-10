"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { BusyLabel } from "@/app/components/status";
import { Bot } from "@/app/onboarding/bot";
import "@/app/onboarding/onboarding.css";
import { logAgainHref, type LikelySpend } from "@/lib/reminders/comeback";

export type Pending = {
  slot: string; name: string; time: string; text: string;
  stats: { loggedToday: string | null; daysCheckedIn: number; usual: LikelySpend[] };
};

export const LOG_SOMETHING = `/chat?question=${encodeURIComponent("I spent ")}`;

const seenKey = (ownerId: string, pending: Pending) => `alfred-checkin-seen:${ownerId}:${new Date().toDateString()}:${pending.slot}`;
const badge = (on: boolean) => {
  try {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    void (on ? nav.setAppBadge?.(1) : nav.clearAppBadge?.())?.catch(() => undefined);
  } catch {}
};

export function takeoverFor(pending: Pending | null, state: { seen: boolean; fromNotification: boolean }): Pending | null {
  if (!pending) return null;
  return state.fromNotification || !state.seen ? pending : null;
}

export function CheckinTakeover({ ownerId }: { ownerId?: string }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);

  useEffect(() => {
    if (!ownerId) return;
    let live = true;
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
          if (fromNotification && body.pending) sessionStorage.removeItem(seenKey(ownerId, body.pending));
          seen = Boolean(body.pending && sessionStorage.getItem(seenKey(ownerId, body.pending)));
        } catch {}
        setPending(takeoverFor(body.pending ?? null, { seen, fromNotification }));
        if (fromNotification) { fromNotification = false; tidyAddress(); }
      } catch {}
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [ownerId]);

  if (!pending || !ownerId) return null;

  const markSeen = () => {
    try { sessionStorage.setItem(seenKey(ownerId, pending), "1"); } catch {}
  };
  const logNow = () => { markSeen(); setPending(null); };
  const openChat = (href: string) => window.location.assign(href);
  const nothing = async () => {
    setLeaving("nothing");
    const response = await fetch("/api/checkins", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer: "nothing", chat: true }) }).catch(() => null);
    if (response?.ok) { badge(false); openChat("/chat"); }
    else setLeaving(null);
  };
  const usual = (say: string) => { markSeen(); setLeaving(say); openChat(logAgainHref(say)); };

  return <CheckinScreen pending={pending} leaving={leaving} onSomethingElse={logNow} onUsual={usual} onNothing={() => void nothing()} />;
}

export function CheckinScreen({ pending, leaving = null, onSomethingElse, onUsual, onNothing }: {
  pending: Pending;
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
      <div className="stats">
        <div className="stat"><span>Logged today</span><strong>{stats.loggedToday ?? "Nothing yet"}</strong></div>
        <div className="stat"><span>Days checked in</span><strong>{stats.daysCheckedIn}</strong></div>
      </div>
      {stats.usual.length ? (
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
