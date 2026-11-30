import type { CSSProperties } from "react";

import { toneStyle } from "@/app/components/category-look";
import { Icon } from "@/app/onboarding/parts";
import "./no-payments-art.css";

/**
 * Fanned payment cards with Alfred, for screens with nothing logged yet
 * (Figma "Illustration / No payments"). With `budgets`, the cards carry
 * spending bars instead (Figma "Illustration / No budgets").
 */
export function NoPaymentsArt({ budgets = false }: { budgets?: boolean }) {
  const bar = (share: number) => budgets ? <s><em style={{ width: `${share}%` }} /></s> : <s />;
  return (
    <div className={budgets ? "no-payments-art budgets" : "no-payments-art"} aria-hidden="true">
      <span className="glow" />
      <span className="pay a" style={toneStyle("eating") as CSSProperties}><i><Icon name="fork-knife" /></i><b />{bar(72)}<u /></span>
      <span className="pay b" style={toneStyle("transport") as CSSProperties}><i><Icon name="car" /></i><b />{bar(45)}<u /></span>
      <span className="pay c" style={toneStyle("groceries") as CSSProperties}><i><Icon name="shopping-cart" /></i><b />{bar(88)}<u /></span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture of Alfred */}
      <img src="/alfred.png" alt="" className="bot" />
      <span className="plus"><Icon name="plus" /></span>
      <span className="dot d1" /><span className="dot d2" /><span className="dot d3" />
    </div>
  );
}
