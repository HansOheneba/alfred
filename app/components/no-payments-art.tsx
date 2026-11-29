import type { CSSProperties } from "react";

import { toneStyle } from "@/app/components/category-look";
import { Icon } from "@/app/onboarding/parts";
import "./no-payments-art.css";

/** Fanned payment cards with Alfred, for screens with nothing logged yet (Figma "Illustration / No payments"). */
export function NoPaymentsArt() {
  return (
    <div className="no-payments-art" aria-hidden="true">
      <span className="glow" />
      <span className="pay a" style={toneStyle("eating") as CSSProperties}><i><Icon name="fork-knife" /></i><b /><s /><u /></span>
      <span className="pay b" style={toneStyle("transport") as CSSProperties}><i><Icon name="car" /></i><b /><s /><u /></span>
      <span className="pay c" style={toneStyle("groceries") as CSSProperties}><i><Icon name="shopping-cart" /></i><b /><s /><u /></span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture of Alfred */}
      <img src="/onboarding/alfred-body.png" alt="" className="bot" />
      <span className="plus"><Icon name="plus" /></span>
      <span className="dot d1" /><span className="dot d2" /><span className="dot d3" />
    </div>
  );
}
