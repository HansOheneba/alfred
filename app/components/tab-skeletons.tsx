import { LoadingWait } from "@/app/components/loading-wait";
import "@/app/activity/activity.css";
import "@/app/investments/invest.css";
import "@/app/budgets/budgets.css";
import "@/app/settings/settings-screen.css";
import "./tab-skeletons.css";

/**
 * Each tab while it loads, drawn like "Home · Loading": the page keeps its own
 * frame and spacing, and its cards are grey blocks of the same shapes. The
 * frames are the pages' own, so on the web Activity's switch keeps the gap it
 * always has at the top left instead of covering a title.
 */
const Block = ({ kind = "" }: { kind?: string }) => <div className={`tab-block ${kind}`} />;

export function PaymentsSkeleton() {
  return (
    <LoadingWait label="Loading your payments" className="alfred-activity tab-loading tab-loading-payments">
      <div className="page-head w-only"><Block kind="pill switch-row" /></div>
      <div className="tab-row"><Block kind="search" /><Block kind="round" /></div>
      <div className="tab-row chips"><Block kind="chip" /><Block kind="chip" /><Block kind="chip" /></div>
      <div className="tab-row pair"><Block kind="small" /><Block kind="small" /></div>
      <Block kind="label" />
      <Block kind="row" />
      <Block kind="row" />
      <Block kind="label" />
      <Block kind="row" />
    </LoadingWait>
  );
}

export function InvestmentsSkeleton() {
  return (
    <LoadingWait label="Loading your investments" className="alfred-invest tab-loading tab-loading-invest">
      <div className="tab-row head w-only"><Block kind="pill switch-row" /></div>
      <Block kind="hero" />
      <Block kind="label" />
      <Block kind="card" />
      <Block kind="label" />
      <Block kind="card tall" />
    </LoadingWait>
  );
}

export function BudgetsSkeleton() {
  return (
    <LoadingWait label="Loading your budgets" className="alfred-budgets tab-loading tab-loading-budgets">
      <div className="tab-row head"><Block kind="pill switcher" /><Block kind="pill new w-only" /></div>
      <Block kind="hero" />
      <Block kind="label" />
      <div className="tab-grid"><Block kind="card" /><Block kind="card" /><Block kind="card" /></div>
    </LoadingWait>
  );
}

export function SettingsSkeleton() {
  return (
    <LoadingWait label="Loading your settings" className="alfred-prefs tab-loading tab-loading-settings">
      <Block kind="label" />
      <Block kind="profile" />
      <Block kind="label" />
      <Block kind="card short" />
      <Block kind="label" />
      <Block kind="card tall" />
      <Block kind="label" />
      <Block kind="card" />
    </LoadingWait>
  );
}

/** The month beside the conversation on the web, while its numbers load. */
export function ChatSideSkeleton() {
  return (
    <aside className="alfred-production-chat-side tab-loading" aria-busy="true" aria-label="Your month">
      <h2>This month so far</h2>
      <Block kind="month" />
    </aside>
  );
}
