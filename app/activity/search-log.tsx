"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "@/app/onboarding/parts";
import { logLabel, type SearchPayment } from "@/lib/finance/search-payment";
import { useSearchApi, type LoggedPayment } from "./search-api";

/** What the count line says over search results. */
export const matchCount = (total: number) => (total === 0 ? "No payments match" : `${total} ${total === 1 ? "payment" : "payments"}`);

/** Chat opens with exactly what the person typed, ready to send. */
export const askHref = (text: string) => `/chat?question=${encodeURIComponent(text.trim())}`;

/** Money as people write it: "50 zł", "$12.50", "GH₵3,000". Whole amounts drop the ".00". */
export function spokenMoney(amount: string, currency: string): string {
  const value = Number(amount.replace(/,/g, ""));
  const digits = Number.isInteger(value) ? 0 : 2;
  const number = value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  let symbol = currency;
  try {
    symbol = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    // An unknown code still reads fine as "XYZ 50".
  }
  if (symbol === currency) return `${currency} ${number}`;
  // Letter symbols like "zł" or "kr" follow the number; marks like "$" and "GH₵" lead it.
  return /\p{Ll}/u.test(symbol) && /^[\p{L}.]+$/u.test(symbol) ? `${number} ${symbol}` : `${symbol}${number}`;
}

/** The toast line after a save: "Logged 50 zł · Transport". */
export const loggedLine = (payment: Pick<LoggedPayment, "amount" | "currency" | "category">) => `Logged ${spokenMoney(payment.amount, payment.currency)} · ${payment.category}`;

/**
 * Reads the search text as a payment (rules only, no model call) and saves it on a tap.
 * `onChanged` runs after a save or an undo so the list can catch up.
 */
export function useSearchLog(text: string, onChanged: () => void) {
  const api = useSearchApi();
  const term = text.trim();
  const [read, setRead] = useState<{ term: string; payment: SearchPayment | null } | null>(null);
  const [logged, setLogged] = useState<LoggedPayment | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const changed = useRef(onChanged);
  useEffect(() => { changed.current = onChanged; }, [onChanged]);

  useEffect(() => {
    if (!term || term.length > 60) return;
    let live = true;
    const timer = window.setTimeout(() => {
      api.read(term).then((payment) => { if (live) setRead({ term, payment }); }, () => { if (live) setRead({ term, payment: null }); });
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [term, api]);

  const payment = read?.term === term ? read.payment : null;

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
      <span className="log-mark"><Icon name="plus" /></span>
      <span className="log-text">{logLabel(payment)}</span>
      <span className="log-tag">{payment.category}</span>
    </button>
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
