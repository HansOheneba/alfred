"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { sendSetupStep } from "@/app/chat/setup-guide-card";
import { buttonClassName } from "@/app/components/button-styles";
import { sheetDragProps } from "@/app/components/sheet-drag";
import { BalanceTextsPicture } from "@/app/onboarding/balance-texts";
import "@/app/onboarding/onboarding.css";
import { ANNOUNCEMENTS, type AnnouncementId } from "@/lib/announcements/catalog";
import "./something-new.css";

/** Each announcement's picture; both forms show it the same way. */
const PICTURES: Record<AnnouncementId, ReactNode> = {
  "balance-texts": <BalanceTextsPicture buttons={false} />,
};

/** Whether Chat can walk them through it right there, so Set it up for me sits beside Set it up in Settings. */
const WALKTHROUGH: Record<AnnouncementId, boolean> = {
  "balance-texts": true,
};

/** Records Set it up. It goes to the announcement's own endpoint, never to the chat, so Alfred isn't asked anything. */
export async function sendAnnouncementAnswer(id: AnnouncementId, request: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await request("/api/announcements/answer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, answer: "set_up" }) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Set it up is recorded, then opens the set-up either way: a failed save only leaves Chat's chips in place. */
function useSetUp(id: AnnouncementId) {
  const router = useRouter();
  return async () => {
    await sendAnnouncementAnswer(id);
    router.push(ANNOUNCEMENTS[id].href);
  };
}

/** Home asks once each time it opens; the server answers with the pop-up only the first time. */
export function SomethingNewOnHome() {
  const [shown, setShown] = useState<AnnouncementId | null>(null);
  useEffect(() => {
    // Only the request that marked it seen gets it back, so its answer is never dropped, even if Home re-mounts meanwhile.
    fetch("/api/announcements", { method: "POST" })
      .then((response) => (response.ok ? (response.json() as Promise<{ ok?: boolean; show?: AnnouncementId | null }>) : null))
      .then((body) => { if (body?.ok && body.show) setShown(body.show); })
      .catch(() => undefined);
  }, []);
  return shown ? <SomethingNewSheet id={shown} onClose={() => setShown(null)} /> : null;
}

/** The pop-up over Home. Closing it without an answer leaves the answer chips in Chat. */
export function SomethingNewSheet({ id, onClose }: { id: AnnouncementId; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const setUp = useSetUp(id);
  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal();
  }, []);
  /** The walkthrough happens in Chat, so it starts there and Chat opens. */
  const walkthrough = async () => {
    setBusy(true);
    if (await sendAnnouncementAnswer(id) && await sendSetupStep("add")) router.push("/chat");
    else setBusy(false);
  };
  return (
    <dialog
      ref={ref}
      className="alfred-dialog alfred-something-new"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <span className="alfred-sheet-handle" data-sheet-handle aria-hidden="true" {...sheetDragProps(onClose)} />
      <div className="alfred-something-new-body">
        <span className="alfred-something-new-pill">New</span>
        <h2 id={titleId}>{ANNOUNCEMENTS[id].title}</h2>
        {PICTURES[id]}
        <div className="alfred-something-new-actions">
          {WALKTHROUGH[id] ? <button type="button" className={buttonClassName({ variant: "secondary" })} disabled={busy} onClick={() => void walkthrough()}>Set it up for me</button> : null}
          <button type="button" className={buttonClassName({ variant: "primary" })} disabled={busy} onClick={() => { setBusy(true); void setUp(); }}>{WALKTHROUGH[id] ? "Set it up in Settings" : "Set it up"}</button>
        </div>
      </div>
    </dialog>
  );
}

/** Alfred's message, read without its "Something new:" lead-in, which the card's New pill already says. */
export function announcementText(text: string): string {
  return text.replace(/^Something new:\s*/i, "").replace(/^./, (first) => first.toUpperCase());
}

/**
 * One card in Chat: New, the title, Alfred's message, the picture, then the answers until either place has one.
 * Set it up for me starts the walkthrough right here in Chat; Set it up in Settings opens the setup screen.
 * Each records the answer.
 */
export function SomethingNewInChat({ id, text, open, onAnswered }: { id: AnnouncementId; text: string; open: boolean; onAnswered?: () => void }) {
  // Closed by the server once either place has an answer, or here as soon as the answer is saved.
  const [state, setState] = useState<"open" | "busy" | "failed" | "answered">("open");
  const setUp = useSetUp(id);
  const walkthrough = async () => {
    setState("busy");
    const saved = await sendAnnouncementAnswer(id) && await sendSetupStep("add");
    setState(saved ? "answered" : "failed");
    // Their Set it up for me and Alfred's first step are in Chat now.
    if (saved) onAnswered?.();
  };
  return (
    <section className="alfred-something-new-chat" aria-label={ANNOUNCEMENTS[id].title}>
      <span className="alfred-something-new-pill">New</span>
      <h2>{ANNOUNCEMENTS[id].title}</h2>
      <p>{announcementText(text)}</p>
      {PICTURES[id]}
      {open && state !== "answered" ? (
        <div className="alfred-something-new-chips" role="group" aria-label={ANNOUNCEMENTS[id].title}>
          {WALKTHROUGH[id] ? <button type="button" className="alfred-chat-answer-chip" disabled={state === "busy"} onClick={() => void walkthrough()}>Set it up for me</button> : null}
          <button type="button" className="alfred-chat-answer-chip" disabled={state === "busy"} onClick={() => { setState("busy"); void setUp(); }}>{WALKTHROUGH[id] ? "Set it up in Settings" : "Set it up"}</button>
          {state === "failed" ? <p className="alfred-production-chat-notSaved" role="alert">That couldn’t be saved. Try again.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
