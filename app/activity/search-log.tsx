"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Spinner } from "@/app/components/status";
import { Icon } from "@/app/onboarding/parts";
import { useCustomCategories } from "@/app/components/category-catalog";
import { logLabel, searchPayment, type SearchPayment } from "@/lib/finance/search-payment";
import type { CategoryRecord } from "@/lib/finance/types";
import { spokenMoney } from "@/lib/finance/spoken-money";
import { useSearchApi, type LoggedPayment } from "./search-api";

/** What the count line says over search results. */
export const matchCount = (total: number) => (total === 0 ? "No payments match" : `${total} ${total === 1 ? "payment" : "payments"}`);

/** Chat opens with exactly what the person typed, ready to send. */
export const askHref = (text: string) => `/chat?question=${encodeURIComponent(text.trim())}`;

export { spokenMoney };

/** The payment a search text describes, or null: nothing over 60 characters, nothing without an amount. */
export function readSearchPayment(term: string, currency: string, custom: readonly CategoryRecord[] = []): SearchPayment | null {
  return term && term.length <= 60 && /\d/.test(term) ? searchPayment(term, currency, custom) : null;
}

/** The toast line after a save: "Logged 50 zł · Transport". */
export const loggedLine = (payment: Pick<LoggedPayment, "amount" | "currency" | "category">) => `Logged ${spokenMoney(payment.amount, payment.currency)} · ${payment.category}`;

/**
 * Reads the search text as a payment, right here in the browser with chat's own rules: typing a
 * search never calls the server. Only tapping "Log …" does, to save it.
 * `onChanged` runs after a save or an undo so the list can catch up.
 */
export function useSearchLog(text: string, onChanged: () => void, currency: string) {
  const api = useSearchApi();
  const custom = useCustomCategories();
  const term = text.trim();
  const [logged, setLogged] = useState<LoggedPayment | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const changed = useRef(onChanged);
  useEffect(() => { changed.current = onChanged; }, [onChanged]);

  const payment = useMemo(() => readSearchPayment(term, currency, custom), [term, currency, custom]);

  /** Saves the payment; true when it saved. */
  const log = useCallback(async (): Promise<boolean> => {
    if (!payment || saving) return false;
    setSaving(true);
    setProblem("");
    try {
      setLogged(await api.log(term, crypto.randomUUID()));
      changed.current();
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That payment could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [api, payment, saving, term]);

  const undo = useCallback(async () => {
    if (!logged) return;
    const saved = logged;
    setLogged(null);
    try {
      await api.undo(saved.transactionId);
      changed.current();
    } catch (error) {
      setLogged(saved);
      setProblem(error instanceof Error ? error.message : "That payment could not be removed.");
    }
  }, [api, logged]);

  // The toast steps aside after a few seconds; Undo is there until then.
  useEffect(() => {
    if (!logged) return;
    const timer = window.setTimeout(() => setLogged(null), 6000);
    return () => window.clearTimeout(timer);
  }, [logged]);

  return { payment, log, saving, logged, undo, problem };
}

/** The first option under the search box when the text reads as a payment. */
export function LogOption({ payment, saving, onLog }: { payment: SearchPayment; saving: boolean; onLog: () => void }) {
  return (
    <button type="button" className="log-option" onClick={onLog} disabled={saving} aria-busy={saving}>
      <span className="log-mark">{saving ? <Spinner /> : <Icon name="plus" />}</span>
      <span className="log-text">{logLabel(payment)}</span>
      <span className="log-tag">{payment.category}</span>
    </button>
  );
}

/** "Saved · Lunch · GHS 15.00": a save or a change made by hand, said once on the screen that now shows it. */
export function SavedToast({ text }: { text: string }) {
  return (
    <div className="logged-toast plain" role="status">
      <span className="logged-mark"><Icon name="check" /></span>
      <span className="logged-text">{text}</span>
    </div>
  );
}

/** "Logged 50 zł · Transport · Undo", floating over the screen. */
export function LoggedToast({ logged, onUndo }: { logged: LoggedPayment; onUndo: () => void }) {
  return (
    <div className="logged-toast" role="status">
      <span className="logged-mark"><Icon name="check" /></span>
      <span className="logged-text">{loggedLine(logged)}</span>
      <button type="button" onClick={onUndo}>Undo</button>
    </div>
  );
}
