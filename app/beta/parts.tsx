import type { CSSProperties, ReactNode } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { categoryLook, toneStyle, type CategoryTone } from "@/app/components/category-look";
import { ICONS, type IconName } from "@/app/onboarding/icons";

/** Icons drawn for the website from the Figma file, on a 24px grid. */
const SITE_ICONS = {
  lock: '<path d="M17 10H7a3 3 0 0 0-3 3v5a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5a3 3 0 0 0-3-3Z"/><path d="M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10h-2.2V7.5a2.3 2.3 0 0 0-4.6 0V10H7.5Z"/>',
  bank: '<path opacity=".2" d="M21.75 9H2.25L12 3l9.75 6Z"/><path d="M2.25 9.75H4.5v6H3a.75.75 0 0 0 0 1.5h18a.75.75 0 0 0 0-1.5h-1.5v-6h2.25a.75.75 0 0 0 .39-1.39l-9.75-6a.75.75 0 0 0-.78 0l-9.75 6a.75.75 0 0 0 .39 1.39ZM6 9.75h3v6H6v-6Zm7.5 0v6h-3v-6h3Zm4.5 6h-3v-6h3v6ZM12 3.88l7.1 4.37H4.9L12 3.88ZM23.25 19.5a.75.75 0 0 1-.75.75h-21a.75.75 0 0 1 0-1.5h21a.75.75 0 0 1 .75.75Z"/>',
  globe: '<path fill-rule="evenodd" clip-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20ZM9.7 4.4A8 8 0 0 0 4.1 11h3.4c.1-2.4.8-4.7 2.2-6.6Zm4.6 0c1.4 1.9 2.1 4.2 2.2 6.6h3.4a8 8 0 0 0-5.6-6.6ZM12 4.6c-1.4 1.7-2.3 4-2.5 6.4h5c-.2-2.4-1.1-4.7-2.5-6.4ZM4.1 13a8 8 0 0 0 5.6 6.6c-1.4-1.9-2.1-4.2-2.2-6.6H4.1Zm5.4 0c.2 2.4 1.1 4.7 2.5 6.4 1.4-1.7 2.3-4 2.5-6.4h-5Zm7 0c-.1 2.4-.8 4.7-2.2 6.6a8 8 0 0 0 5.6-6.6h-3.4Z"/>',
  send: '<path opacity=".2" d="M19.59 11.59 5.15 19.85a.69.69 0 0 1-.98-.83L6.88 11 4.17 2.98a.69.69 0 0 1 .98-.83l14.44 8.24a.69.69 0 0 1 0 1.2Z"/><path d="M19.93 9.8 5.49 1.56A1.38 1.38 0 0 0 3.52 3.2L6.15 11l-2.63 7.8a1.38 1.38 0 0 0 1.97 1.65l14.43-8.26a1.38 1.38 0 0 0 0-2.4ZM4.81 19.24l2.56-7.55h5a.69.69 0 0 0 0-1.38h-5L4.82 2.76 19.25 11 4.81 19.24Z"/>',
  plus: '<path d="M19.25 11a.69.69 0 0 1-.69.69h-6.87v6.87a.69.69 0 0 1-1.38 0v-6.87H3.44a.69.69 0 0 1 0-1.38h6.87V3.44a.69.69 0 0 1 1.38 0v6.87h6.87a.69.69 0 0 1 .69.69Z"/>',
  mic: '<path d="M11 15.13A4.13 4.13 0 0 0 15.13 11V5.5a4.13 4.13 0 0 0-8.26 0V11A4.13 4.13 0 0 0 11 15.13ZM8.25 5.5a2.75 2.75 0 0 1 5.5 0V11a2.75 2.75 0 0 1-5.5 0V5.5Zm3.44 12.34v2.1a.69.69 0 0 1-1.38 0v-2.1A6.89 6.89 0 0 1 4.13 11a.69.69 0 0 1 1.37 0 5.5 5.5 0 0 0 11 0 .69.69 0 0 1 1.38 0 6.89 6.89 0 0 1-6.19 6.84Z"/>',
  info: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm1-11.5a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0ZM13 11v6h-2v-6h2Z"/>',
} as const;
export type SiteIconName = keyof typeof SITE_ICONS;

/** A static icon. The markup is our own, never anything people typed. */
export function SiteIcon({ name, size = 24, className }: { name: SiteIconName; size?: number; className?: string }) {
  const box = name === "send" || name === "plus" || name === "mic" ? 22 : 24;
  return <svg className={className} width={size} height={size} viewBox={`0 0 ${box} ${box}`} fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SITE_ICONS[name] }} />;
}

/** One of the app's category icons (Phosphor duotone, 256 grid). */
export function AppIcon({ name, className }: { name: IconName; className?: string }) {
  return <svg className={className} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

export function Logo() {
  return (
    <span className="beta-logo">
      <AlfredAvatar sizeClass="size-8" sizes="64px" loading="eager" />
      <span>Alfred</span>
    </span>
  );
}

/** The round coloured tile a category gets in the app. */
export function CategoryBadge({ category, type = "expense", size = 40 }: { category: string; type?: "income" | "expense"; size?: number }) {
  const look = categoryLook(category, type);
  return (
    <span className="beta-badge" style={{ ...toneStyle(look.tone), "--size": `${size}px` } as CSSProperties}>
      <AppIcon name={look.icon} />
    </span>
  );
}

export function YouBubble({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`beta-you ${className}`}>
      <p className="beta-bubble beta-bubble-you">{children}</p>
    </div>
  );
}

export function AlfredBubble({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`beta-alfred ${className}`}>
      <AlfredAvatar sizeClass="beta-alfred-avatar" sizes="56px" />
      <p className="beta-bubble beta-bubble-alfred">{children}</p>
    </div>
  );
}

/** A logged payment, as the app's transaction row shows it. */
export function PaymentRow({ name, category, meta, amount, type = "expense" }: { name: string; category: string; meta: string; amount: string; type?: "income" | "expense" }) {
  return (
    <div className="beta-row">
      <CategoryBadge category={category} type={type} />
      <span className="beta-row-text">
        <span className="beta-row-name">{name}</span>
        <span className="beta-row-meta">{meta}</span>
      </span>
      <span className={`beta-row-amount tabular-nums${type === "income" ? " is-income" : ""}`}>{amount}</span>
    </div>
  );
}

export type MonthSlice = { label: string; amount: string; share: number; tone: CategoryTone };

/** "Where it went": the month's spending split by category. */
export function WhereItWent({ slices, className = "" }: { slices: MonthSlice[]; className?: string }) {
  return (
    <div className={`beta-month ${className}`}>
      <p className="beta-month-title">Where it went</p>
      <div className="beta-month-bar" aria-hidden="true">
        {slices.map((slice) => (
          <span key={slice.label} style={{ flexGrow: slice.share, background: `var(--cat-${slice.tone})` }} />
        ))}
      </div>
      <ul className="beta-month-legend">
        {slices.map((slice) => (
          <li key={slice.label}>
            <span className="beta-month-dot" style={{ background: `var(--cat-${slice.tone})` }} aria-hidden="true" />
            <span>{slice.label}</span>
            <span className="tabular-nums">{slice.amount}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
