import type { ReactNode } from "react";
import { categoryLook, toneStyle } from "@/app/components/category-look";
import type { IconName } from "@/app/onboarding/icons";
import { Icon } from "@/app/onboarding/parts";
import type { ThreadMessage } from "@/lib/accounts/thread";
import { BETWEEN_ACCOUNTS } from "@/lib/bank/reason-choices";
import { sourceName } from "@/lib/bank/source-name";
import { formatAmount, toMinor } from "@/lib/finance/money";
import "./notice-card.css";

const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Accra" });
const SOURCE_ICON: Record<string, IconName> = { momo: "device-mobile", hubtel: "wallet" };
const sourceIcon = (source: string): IconName => SOURCE_ICON[source] ?? "bank";

export type NoticeStatus = "logged" | "needs-reason" | "pending" | "removed";
const STATUS: Record<NoticeStatus, { label: string; icon: IconName }> = {
  logged: { label: "Logged", icon: "check" },
  "needs-reason": { label: "Needs a reason", icon: "hourglass" },
  pending: { label: "Pending", icon: "hourglass" },
  removed: { label: "Removed", icon: "x" },
};

type Notice = Pick<ThreadMessage, "text" | "createdAt" | "notice" | "moved" | "receipts" | "receiptsGone" | "paymentNotice">;

export function noticeStatus(message: Notice): NoticeStatus {
  if (message.receiptsGone) return "removed";
  if (message.notice?.pending) return "pending";
  if (message.paymentNotice?.requiresPurpose) return "needs-reason";
  if (message.notice?.hold) return "pending";
  return "logged";
}

/** Where the text came from: "MoMo text", or "MoMo and Hubtel texts" for both sides of a transfer. */
export function noticeSource(message: Notice): string {
  if (message.moved) {
    const names = [...new Set([message.moved.from.source, message.moved.to.source].map(sourceName))];
    return names.length > 1 ? `${names.join(" and ")} texts` : `${names[0]} texts`;
  }
  return `${sourceName(message.notice?.source ?? "other")} text`;
}

/** A logged card that a tap can change: the text it came from, which way the money went, and what it counts as now. */
export type ChangeableNotice = { bankMessageId: string; direction: "in" | "out"; current: string };

/** A card logged from a text, as income, spending or Between my accounts, can be tapped to say what it was instead. */
export function changeableNotice(message: Notice): ChangeableNotice | null {
  const id = message.paymentNotice?.bankMessageId, notice = message.notice;
  if (!id || !notice || noticeStatus(message) !== "logged") return null;
  const current = notice.between ? BETWEEN_ACCOUNTS : message.receipts?.[0]?.category;
  return current ? { bankMessageId: id, direction: notice.direction, current } : null;
}

/** The question the notice still asks, if any: what a payment was for, or whether a text repeats another. */
export function noticeQuestion(message: Notice): string | null {
  if (message.paymentNotice?.requiresPurpose) return "What was this for?";
  const last = message.text.trim().split(/(?<=[.?!])\s+/).at(-1) ?? "";
  return last.endsWith("?") ? last : null;
}

type Look = { icon: IconName; style: Record<string, string> };
const TRANSFER: Look = { icon: "transfer", style: { "--fg": "var(--accent)", "--bgc": "var(--accent-soft)" } };
const MONEY_IN: Look = { icon: "hand-coins", style: toneStyle("income") };
const spent = (category: string): Look => { const look = categoryLook(category); return { icon: look.icon, style: toneStyle(look.tone) }; };

function Line({ look, name, detail, amount }: { look: Look; name: string; detail: string; amount: ReactNode }) {
  return (
    <div className="alfred-notice-line">
      <span className="alfred-notice-tile" style={look.style}><Icon name={look.icon} /></span>
      <span className="alfred-notice-what"><strong>{name}</strong><span>{detail}</span></span>
      {amount}
    </div>
  );
}

function Fee({ fee, currency }: { fee?: string; currency: string }) {
  return fee && toMinor(fee) > 0 ? <div className="alfred-notice-fee"><span>Fee · counts as spending</span><span>−{formatAmount(fee, currency)}</span></div> : null;
}

/**
 * A payment read from a bank or mobile money text: a notice, not a message from Alfred (Figma "Chat · Automatic payments as notices").
 * `onChange` makes the whole card one tap target, for a logged card whose reason can be changed.
 */
export function NoticeCard({ message, children, onChange }: { message: Notice; children?: ReactNode; onChange?: () => void }) {
  const status = noticeStatus(message);
  const source = noticeSource(message);
  const at = message.notice?.at ?? message.createdAt;
  const question = noticeQuestion(message);
  const { moved, notice } = message;
  const receipt = message.receipts?.[0];
  return (
    <section className="alfred-notice" data-changeable={onChange ? true : undefined} aria-label={`Payment from a ${source.replace(/ texts?$/, "")} text`} data-status={status}>
      <header className="alfred-notice-head">
        <span className="alfred-notice-from">
          <span className="alfred-notice-sourceIcon"><Icon name={moved ? sourceIcon(moved.from.source) : sourceIcon(notice?.source ?? "other")} /></span>
          <span className="alfred-notice-source">{source}</span>
          <span aria-hidden="true">·</span>
          {Number.isFinite(Date.parse(at)) ? <time dateTime={at}>{clock.format(new Date(at))}</time> : null}
        </span>
        <span className="alfred-notice-status" data-status={status}><Icon name={STATUS[status].icon} />{STATUS[status].label}</span>
      </header>
      {moved ? (
        <>
          <div className="alfred-notice-body">
            <Line look={TRANSFER} name="Transfer" detail="Between your accounts" amount={<span className="alfred-notice-amount" data-direction="between">{formatAmount(moved.amount, moved.currency)}</span>} />
            <div className="alfred-notice-route">
              <span className="alfred-notice-place"><span className="alfred-notice-placeIcon"><Icon name={sourceIcon(moved.from.source)} /></span>{moved.from.name}</span>
              <span className="alfred-notice-chevron" role="img" aria-label="to"><Icon name="caret-right" /></span>
              <span className="alfred-notice-place"><span className="alfred-notice-placeIcon"><Icon name={sourceIcon(moved.to.source)} /></span>{moved.to.name}</span>
            </div>
          </div>
          <Fee fee={moved.fee} currency={moved.currency} />
        </>
      ) : notice ? (
        <>
          <div className="alfred-notice-body">
            <Line
              look={notice.between ? TRANSFER : notice.direction === "in" ? MONEY_IN : spent(receipt?.category ?? "")}
              name={notice.between ? notice.party ?? "Transfer" : receipt?.item ?? notice.party ?? (notice.direction === "in" ? "Money in" : "Money out")}
              detail={notice.between ? "Between your accounts" : status === "needs-reason" || !receipt ? (notice.direction === "in" ? "Money in" : "Money out") : receipt.category}
              amount={notice.between
                ? <span className="alfred-notice-amount" data-direction="between">{formatAmount(notice.amount, notice.currency)}</span>
                : <span className="alfred-notice-amount" data-direction={notice.direction}>{notice.direction === "in" ? "+" : "−"}{formatAmount(receipt?.amount ?? notice.amount, receipt?.currency ?? notice.currency)}</span>} />
          </div>
          <Fee fee={notice.fee} currency={notice.currency} />
        </>
      ) : null}
      {question && (children || status === "needs-reason") ? <p className="alfred-notice-question">{question}</p> : null}
      {children}
      {onChange ? <button type="button" className="alfred-notice-change" aria-label="What was this?" onClick={onChange} /> : null}
    </section>
  );
}
