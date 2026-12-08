"use client";

import Link from "next/link";
import { useState } from "react";

/** Set it up opens the setup on Step 1, past the intro the banner already stands in for. */
export const LOGGING_SETUP_FROM_HOME = "/onboarding/texts?start=copy";

/** Saves Not now for the account. A failed save only means the banner comes back next time. */
export function dismissLoggingBanner(request: typeof fetch = fetch): Promise<boolean> {
  return request("/api/bank/automation/banner", { method: "DELETE" }).then((response) => response.ok, () => false);
}

/** Home's offer to log payments from their texts, for an iPhone that hasn't linked the shortcut. Not now hides it for good. */
export function LoggingBanner() {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <section className="logging-banner" aria-labelledby="home-logging-banner">
      <h2 id="home-logging-banner">Log your payments automatically</h2>
      <div className="logging-banner-actions">
        <Link className="go" href={LOGGING_SETUP_FROM_HOME}>Set it up</Link>
        <button type="button" onClick={() => { setShown(false); void dismissLoggingBanner(); }}>Not now</button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- Alfred's own picture in /public, drawn at one size */}
      <img src="/alfred.png" alt="" width={92} height={92} />
    </section>
  );
}
