import { ICONS, type IconName } from "@/app/onboarding/icons";
import type { MovedCard as Card } from "@/lib/accounts/messages";
import { formatAmount, toMinor } from "@/lib/finance/money";
import "./moved-card.css";

/** Figma "Icon/transfer": two arrows passing. */
const TRANSFER = "M20.03 17.03l-3 3a.75.75 0 0 1-1.06-1.06l1.72-1.72H4.5a.75.75 0 0 1 0-1.5h13.19l-1.72-1.72a.75.75 0 1 1 1.06-1.06l3 3a.75.75 0 0 1 0 1.06ZM6.97 11.03a.75.75 0 0 0 1.06-1.06L6.31 8.25H19.5a.75.75 0 0 0 0-1.5H6.31l1.72-1.72a.75.75 0 0 0-1.06-1.06l-3 3a.75.75 0 0 0 0 1.06l3 3Z";

const PLACE_ICON: Record<string, IconName> = { hubtel: "wallet", momo: "device-mobile" };

function Place({ place }: { place: Card["from"] }) {
  return (
    <span className="alfred-production-chat-movedPlace">
      <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[PLACE_ICON[place.source] ?? "bank"] }} />
      {place.name}
    </span>
  );
}

/** Money moved between two of the person's own accounts (Figma "Chat · Money moved between your own accounts · card"). */
export function MovedCard({ card }: { card: Card }) {
  const fee = card.fee && toMinor(card.fee) > 0 ? card.fee : null;
  return (
    <section className="alfred-production-chat-moved" aria-label="Transfer between your accounts">
      <div className="alfred-production-chat-movedTop">
        <span className="alfred-production-chat-movedIcon"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path opacity=".2" d="M19.5 7.5v9h-15v-9h15Z" /><path d={TRANSFER} /></svg></span>
        <span className="alfred-production-chat-movedText">
          <strong>{formatAmount(card.amount, card.currency)}</strong>
          <span>Transfer between your accounts</span>
        </span>
      </div>
      <div className="alfred-production-chat-movedRoute">
        <Place place={card.from} />
        <svg className="alfred-production-chat-movedChevron" viewBox="0 0 256 256" fill="currentColor" aria-label="to" role="img" dangerouslySetInnerHTML={{ __html: ICONS["caret-right"] }} />
        <Place place={card.to} />
      </div>
      {fee ? <div className="alfred-production-chat-movedFee"><span>Fee · counts as spending</span><span>−{formatAmount(fee, card.currency)}</span></div> : null}
    </section>
  );
}
