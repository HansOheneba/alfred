"use client";

import { useSyncExternalStore } from "react";

import { Bot } from "@/app/onboarding/bot";
import "@/app/onboarding/onboarding.css";

const noSubscription = () => () => {};
const todayLabel = () => new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

/** A lock screen showing what a check-in does: one notification, then Alfred takes the whole screen. */
export function ReminderPreview({ className = "" }: { className?: string }) {
  // Read the date in the browser only, so the preview shows the person's own today.
  const today = useSyncExternalStore(noSubscription, todayLabel, () => "");
  return (
    <div className={`lockprev ${className}`.trim()} aria-hidden="true">
      <div className="day">{today}</div>
      <div className="clock">8:00</div>
      <div className="lp-stack">
        <div className="lp-n">
          <Bot size={34} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t">Evening check-in <span>now</span></div>
            <div className="b">How did today go?</div>
          </div>
        </div>
      </div>
      <div className="lp-full"><Bot size={72} float /><div className="k">Evening check-in</div><div className="clock">8:00 PM</div><div className="go">Log now</div></div>
    </div>
  );
}
