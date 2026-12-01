"use client";

import { useState, type CSSProperties } from "react";

import { useCategoryLook } from "@/app/components/category-catalog";
import { toneStyle } from "@/app/components/category-look";
import { money } from "@/app/components/money-format";
import { Icon } from "@/app/onboarding/parts";
import { offerText, type TrackedCard as Tracked } from "@/lib/finance/budget-offer";
import "./tracked-card.css";

/** Makes the offered amount this month's budget for the category. */
export async function setOfferedBudget(category: string, minor: number, month: string): Promise<boolean> {
  const response = await fetch("/api/budgets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category, amount: (minor / 100).toFixed(2), period: month }) }).catch(() => null);
  const body = (await response?.json().catch(() => null)) as { ok?: boolean } | null;
  return Boolean(response?.ok && body?.ok);
}

/** "Not now": the offer stays away for 30 days. */
export async function dismissOffer(category: string): Promise<boolean> {
  const response = await fetch("/api/budgets/tracked", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ category }) }).catch(() => null);
  return Boolean(response?.ok);
}

/**
 * A category they keep an eye on, with no limit: what went on it this month,
 * and nothing else. Once there's enough spending to go on, one line offers a
 * limit from it: "Set it" makes that the budget, "Change" picks another amount.
 */
export function TrackedCard({ item, currency, month, onChange, onSaved, compact = false }: {
  item: Tracked;
  currency: string;
  /** The month a budget set from here is for, "YYYY-MM". */
  month: string;
  onChange: (category: string, minor: number) => void;
  onSaved: () => void;
  /** A row in a list rather than a card of its own. */
  compact?: boolean;
}) {
  const look = useCategoryLook()(item.category);
  const [state, setState] = useState<"idle" | "busy" | "gone" | "failed">("idle");
  const offer = state === "gone" ? null : item.offerMinor;

  const set = async () => {
    if (!offer) return;
    setState("busy");
    if (await setOfferedBudget(item.category, offer, month)) onSaved();
    else setState("failed");
  };
  const notNow = async () => {
    setState("gone");
    if (!(await dismissOffer(item.category))) setState("idle");
  };

  return (
    <div className={compact ? "alfred-tracked compact" : "alfred-tracked"}>
      <div className="tracked-head">
        <span className="tracked-icon" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
        <span className="tracked-name"><b>{item.category}</b><small>{money(item.spentMinor, currency)} spent this month</small></span>
      </div>
      {offer ? (
        <div className="tracked-offer">
          <p>{offerText(item.category, offer, currency)}</p>
          <div className="tracked-actions">
            <button type="button" className="set" disabled={state === "busy"} onClick={() => void set()}>{state === "busy" ? "Setting…" : "Set it"}</button>
            <button type="button" className="change" onClick={() => onChange(item.category, offer)}>Change</button>
            <button type="button" className="not-now" aria-label="Not now" onClick={() => void notNow()}><Icon name="x" /></button>
          </div>
          {state === "failed" ? <p className="tracked-problem" role="alert">That budget couldn’t be set. Try again.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
