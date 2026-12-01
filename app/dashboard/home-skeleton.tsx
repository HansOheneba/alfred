import { LoadingWait } from "@/app/components/loading-wait";
import { Icon } from "@/app/onboarding/parts";
import { CurrentMonth } from "./current-month";
import "./home.css";

/** Home while it loads, from the "Home · Loading" frames: the month and Add transaction stay put, the cards are grey blocks. */
export function HomeSkeleton() {
  return (
    <LoadingWait label="Loading Home" className="alfred-home alfred-home-loading">
      <header className="home-top">
        <div className="switcher">
          <span className="arrow"><Icon name="caret-left" /></span>
          <span className="current"><CurrentMonth /></span>
          <span className="arrow off"><Icon name="caret-right" /></span>
        </div>
        <span className="add"><Icon name="chat-circle-dots" />Tell Alfred</span>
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
