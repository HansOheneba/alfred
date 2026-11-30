import { LoadingWait } from "@/app/components/loading-wait";
import { Icon } from "@/app/onboarding/parts";
import "./home.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Home while it loads, from the "Home · Loading" frames: the month and Add transaction stay put, the cards are grey blocks. */
export function HomeSkeleton() {
  const now = new Date();
  return (
    <LoadingWait label="Loading Home" className="alfred-home alfred-home-loading">
      <header className="home-top">
        <div className="switcher">
          <span className="arrow"><Icon name="caret-left" /></span>
          <span className="current">{MONTHS[now.getUTCMonth()]} {now.getUTCFullYear()}</span>
          <span className="arrow off"><Icon name="caret-right" /></span>
        </div>
        <span className="add"><Icon name="plus" />Add transaction</span>
      </header>
      <div className="block hero-block" />
      <div className="blocks">
        <div className="block" />
        <div className="block" />
        <div className="block label-block" />
        <div className="block" />
      </div>
    </LoadingWait>
  );
}
