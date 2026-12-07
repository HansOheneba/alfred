"use client";

import type { CSSProperties } from "react";

import "./month-card.css";
import { categoryLook, toneStyle } from "@/app/components/category-look";
import { money, signed } from "@/app/components/money-format";
import { Icon } from "@/app/onboarding/parts";
import type { MonthCard } from "@/lib/finance/month-card";

/** "How's my month looking?" as a card: left, in and out, where it went, and each category against its budget. */
export function MonthCardView({ card, onAsk }: { card: MonthCard; onAsk?: (text: string) => void }) {
  const left = card.inMinor - card.outMinor;
  const shown = card.rows.reduce((sum, row) => sum + row.minor, 0);
  return (
    <section className="alfred-month" aria-label={`${card.title}, ${card.span}`}>
      <header><b>{card.title}</b><span>{card.span}</span></header>
      <div className="left">
        <small>Left</small>
        <strong className={left < 0 ? "out" : "in"}>{money(left, card.currency)}</strong>
      </div>
      <div className="io">
        <div><span className="label"><i className="up"><Icon name="caret-up" /></i>In</span><b className="in">{signed("+", money(card.inMinor, card.currency))}</b></div>
        <div><span className="label"><i className="down"><Icon name="caret-down" /></i>Out</span><b className="out">{signed("−", money(card.outMinor, card.currency))}</b></div>
      </div>
      {card.rows.length ? (
        <>
          <div className="split" aria-hidden="true">
            {card.rows.map((row) => <span key={row.category} style={{ ...toneStyle(categoryLook(row.category).tone), flexGrow: shown ? row.minor / shown : 1 } as CSSProperties} />)}
          </div>
          <ul>
            {card.rows.map((row) => {
              const look = categoryLook(row.category);
              const over = row.budget ? row.budget.spentMinor > row.budget.budgetMinor : false;
              const body = (
                <>
                  <span className="tile" style={toneStyle(look.tone) as CSSProperties}><Icon name={look.icon} /></span>
                  <span className="text">
                    <span className="top"><b>{row.label}</b><b className={over ? "over" : undefined}>{money(row.minor, card.currency)}</b></span>
                    {row.budget ? (
                      <span className="budget">
                        <span className={`track${over ? " over" : ""}`}><span style={{ width: `${Math.min(100, (row.budget.spentMinor / row.budget.budgetMinor) * 100)}%` }} /></span>
                        <small className={over ? "over" : undefined}>{over ? `${money(row.budget.spentMinor - row.budget.budgetMinor, card.currency)} over` : `of ${money(row.budget.budgetMinor, card.currency)}`}</small>
                      </span>
                    ) : null}
                  </span>
                </>
              );
              return <li key={row.category}>{onAsk ? <button type="button" onClick={() => onAsk(row.ask)}>{body}</button> : <div>{body}</div>}</li>;
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
