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

const PICTURES: Record<AnnouncementId, ReactNode> = {
  "balance-texts": <BalanceTextsPicture />,
};

const WALKTHROUGH: Record<AnnouncementId, boolean> = {
  "balance-texts": true,
};

export async function sendAnnouncementAnswer(id: AnnouncementId, request: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await request("/api/announcements/answer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, answer: "set_up" }) });
    return response.ok;
  } catch {
    return false;
  }
}

function useSetUp(id: AnnouncementId) {
  const router = useRouter();
  return async () => {
    await sendAnnouncementAnswer(id);
    router.push(ANNOUNCEMENTS[id].href);
  };
}

export function SomethingNewOnHome() {
  const [shown, setShown] = useState<AnnouncementId | null>(null);
  useEffect(() => {
    fetch("/api/announcements", { method: "POST" })
      .then((response) => (response.ok ? (response.json() as Promise<{ ok?: boolean; show?: AnnouncementId | null }>) : null))
      .then((body) => { if (body?.ok && body.show) setShown(body.show); })
      .catch(() => undefined);
  }, []);
  return shown ? <SomethingNewSheet id={shown} onClose={() => setShown(null)} /> : null;
}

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
  const walkthrough = async () => {
    setBusy(true);
    if (await sendAnnouncementAnswer(id) && await sendSetupStep("copy")) router.push("/chat");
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

export function announcementText(text: string): string {
  return text.replace(/^Something new:\s*/i, "").replace(/^./, (first) => first.toUpperCase());
}

export function SomethingNewInChat({ id, text, open, onAnswered }: { id: AnnouncementId; text: string; open: boolean; onAnswered?: () => void }) {
  const [state, setState] = useState<"open" | "busy" | "failed" | "answered">("open");
  const setUp = useSetUp(id);
  const walkthrough = async () => {
    setState("busy");
    const saved = await sendAnnouncementAnswer(id) && await sendSetupStep("copy");
    setState(saved ? "answered" : "failed");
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
