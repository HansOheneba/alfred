"use client";

import { useState, type ReactNode } from "react";

import "./activity-switch.css";

export type ActivityView = "payments" | "investments";

const VIEWS: { value: ActivityView; label: string }[] = [
  { value: "payments", label: "Payments" },
  { value: "investments", label: "Investments" },
];

/**
 * Payments | Investments at the top of Activity, for people who invest. Both
 * sides live on the one page: switching swaps them in place, and the address
 * keeps the choice so a reload or a shared link opens the same side.
 */
export function ActivityTabs({ initial, payments, investments }: { initial: ActivityView; payments: ReactNode; investments: ReactNode }) {
  const [view, setView] = useState(initial);
  const pick = (next: ActivityView) => {
    setView(next);
    try {
      const url = new URL(window.location.href);
      if (next === "investments") url.searchParams.set("view", "investments");
      else url.searchParams.delete("view");
      window.history.replaceState(window.history.state, "", url);
    } catch { /* The address just doesn't follow. */ }
  };
  return (
    <div className="alfred-activity-tabs">
      <div className="alfred-activity-switch">
        <div role="tablist" aria-label="Activity">
          {VIEWS.map((item) => (
            <button key={item.value} type="button" role="tab" id={`activity-tab-${item.value}`} aria-controls={`activity-panel-${item.value}`} aria-selected={view === item.value} onClick={() => pick(item.value)}>{item.label}</button>
          ))}
        </div>
      </div>
      {VIEWS.map((item) => (
        <div key={item.value} role="tabpanel" id={`activity-panel-${item.value}`} aria-labelledby={`activity-tab-${item.value}`} hidden={view !== item.value}>
          {item.value === "payments" ? payments : investments}
        </div>
      ))}
    </div>
  );
}
