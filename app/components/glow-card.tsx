import { plain, plainBrief, whole } from "@/app/components/money-format";
import "./glow-card.css";

/** "GHS 6,240.00" set big for a Glow card, with the currency and the pennies quieter. */
export function Figure({ minor, currency }: { minor: number; currency: string }) {
  const shown = plainBrief(minor);
  const cents = /\.\d{2}$/.test(shown) ? shown.slice(-3) : "";
  return <span className={`figure${shown.length > 9 ? " long" : ""}`}><small>{currency}</small><b>{cents ? shown.slice(0, -3) : shown}</b>{cents ? <em>{cents}</em> : null}</span>;
}

/** A smaller amount for half a Glow card, stepping down as it grows: pennies go from a million, and from a billion it's "1.2B". */
export function HalfFigure({ minor, currency }: { minor: number; currency: string }) {
  const units = Math.abs(minor) / 100;
  const shown = units >= 1_000_000_000 ? units.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }) : units >= 1_000_000 ? whole(minor) : plain(minor);
  const cents = /\.\d{2}$/.test(shown) ? shown.slice(-3) : "";
  const size = shown.length > 10 ? " smaller" : shown.length > 8 ? " small" : "";
  return <span className={`figure half${size}`}><small>{currency}</small><b>{cents ? shown.slice(0, -3) : shown}</b>{cents ? <em>{cents}</em> : null}</span>;
}
