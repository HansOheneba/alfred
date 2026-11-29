import Link from "next/link";

import "./activity-switch.css";

export type ActivityView = "payments" | "investments";

/** Payments | Investments at the top of Activity. Only for people who invest. */
export function ActivitySwitch({ view, payments = "/activity", investments = "/activity?view=investments" }: { view: ActivityView; payments?: string; investments?: string }) {
  return (
    <div className="alfred-activity-switch">
      <nav aria-label="Activity">
        <Link href={payments} aria-current={view === "payments" ? "page" : undefined} replace scroll={false}>Payments</Link>
        <Link href={investments} aria-current={view === "investments" ? "page" : undefined} replace scroll={false}>Investments</Link>
      </nav>
    </div>
  );
}
