import { plainBrief } from "@/app/components/money-format";
import "./glow-card.css";

/** "GHS 6,240.00" set big for a Glow card, with the currency and the pennies quieter. */
export function Figure({ minor, currency }: { minor: number; currency: string }) {
  const shown = plainBrief(minor);
  const cents = /\.\d{2}$/.test(shown) ? shown.slice(-3) : "";
  return <span className={`figure${shown.length > 9 ? " long" : ""}`}><small>{currency}</small><b>{cents ? shown.slice(0, -3) : shown}</b>{cents ? <em>{cents}</em> : null}</span>;
}
