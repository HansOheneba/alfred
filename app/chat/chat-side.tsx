"use client";

import { money } from "@/app/components/money-format";
import { ChatSideSkeleton } from "@/app/components/tab-skeletons";
import type { ChatContext } from "@/lib/web/chat-context";

/** Budgets close to or past their limit, fullest first, as the web side column's "Worth a look". */
export function worthALook(context: ChatContext): { title: string; detail: string }[] {
  const end = new Date(`${context.month.end}T00:00:00Z`).getTime();
  const today = new Date(`${context.today}T00:00:00Z`).getTime();
  const daysLeft = Math.max(0, Math.round((end - today) / 86_400_000));
  const left = daysLeft === 0 ? "Last day of the month" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left this month`;
  return context.budgets
    .filter(budget => budget.budgetMinor > 0 && budget.spentMinor / budget.budgetMinor >= 0.8)
    .sort((a, b) => b.spentMinor / b.budgetMinor - a.spentMinor / a.budgetMinor)
    .slice(0, 3)
    .map(budget => budget.remainingMinor < 0
      ? { title: `${budget.category} is ${money(-budget.remainingMinor, budget.currency)} over budget`, detail: left }
      : { title: `${budget.category} is at ${Math.floor(budget.spentMinor / budget.budgetMinor * 100)}% of your budget`, detail: left });
}

/** Web only, from "Web / Ask Alfred": the month so far and anything worth a look, beside the conversation. */
export function ChatSide({ context }: { context: ChatContext | null }) {
  if (!context) return <ChatSideSkeleton />;
  const { incomeMinor, spentMinor, count } = context.month;
  // Older cached contexts have no count; nothing in and nothing out means nothing logged.
  const empty = count === undefined ? incomeMinor === 0 && spentMinor === 0 : count === 0;
  const items = worthALook(context);
  return (
    <aside className="alfred-production-chat-side" aria-label="Your month">
      <h2>This month so far</h2>
      {empty
        ? <p className="alfred-production-chat-sideCard alfred-production-chat-monthEmpty">Nothing logged yet this month.</p>
        : <dl className="alfred-production-chat-sideCard alfred-production-chat-month">
          <div><dt>Money in</dt><dd className="is-income">{money(incomeMinor, context.currency)}</dd></div>
          <div><dt>Spent</dt><dd>{money(spentMinor, context.currency)}</dd></div>
          <div><dt>Left</dt><dd>{money(incomeMinor - spentMinor, context.currency)}</dd></div>
        </dl>}
      {items.length ? <>
        <h2>Worth a look</h2>
        <ul className="alfred-production-chat-sideCard alfred-production-chat-worth">
          {items.map(item => <li key={item.title}><p>{item.title}</p><p>{item.detail}</p></li>)}
        </ul>
      </> : null}
    </aside>
  );
}
