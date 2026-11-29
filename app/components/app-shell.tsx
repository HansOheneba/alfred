"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

import { useChatViewport } from "./chat-viewport";
import { CategoryCatalogProvider } from "./category-catalog";
import { buttonClassName } from "./button-styles";
import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { ChatContextButton } from "@/app/chat/chat-context-control";
import { ChatMessageAlert, ChatUnreadBadge, useMessageAlerts } from "@/app/chat/message-alerts";
import { getMutationRecoveryServerSnapshot, getMutationRecoverySnapshot, MUTATION_UNCONFIRMED_MESSAGE, subscribeMutationRecovery } from "./mutation-request";
import { serializeBrowserPreferenceWrite } from "@/lib/portability/browser-preferences-lock";
import { INVEST_CACHE_PREFIX } from "@/app/onboarding/invest-cache";
import { CheckinTakeover } from "./checkin-takeover";
import "./app-ui.css";
import "./header-controls.css";

export type Section = "chat" | "dashboard" | "activity" | "budgets" | "accounts" | "investments" | "projects" | "review" | "settings";

/** Filled two-tone tab icons from the design file: a solid shape with light cut-in details. */
const NAV: { section: Section; href: string; label: string; icon: { shape: string; cut: string } }[] = [
  {
    section: "dashboard",
    href: "/dashboard",
    label: "Home",
    icon: {
      shape: "M2 11.4c0-.9.4-1.7 1.1-2.3l7.4-6a2.4 2.4 0 0 1 3 0l7.4 6c.7.6 1.1 1.4 1.1 2.3V19a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z",
      cut: "M9.5 22v-4.5a2.5 2.5 0 0 1 5 0V22z",
    },
  },
  {
    section: "activity",
    href: "/activity",
    label: "Activity",
    icon: {
      shape: "M4 5a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v16.2c0 .6-.7 1-1.2.6L16.5 20l-2.3 1.8a1 1 0 0 1-1.3 0L12 21l-.9.8a1 1 0 0 1-1.3 0L7.5 20l-2.3 1.8c-.5.4-1.2 0-1.2-.6z",
      cut: "M11.9 11.4a1.1 1.1 0 0 1 0 2.2H9.1a1.1 1.1 0 0 1 0-2.2zm3-4.4a1.1 1.1 0 0 1 0 2.2H9.1a1.1 1.1 0 0 1 0-2.2z",
    },
  },
  {
    section: "budgets",
    href: "/budgets",
    label: "Budgets",
    icon: {
      shape: "M12 22c5.5 0 10-4.5 10-10S17.5 2 12 2 2 6.5 2 12s4.5 10 10 10",
      cut: "M12 12V5.2a6.8 6.8 0 0 1 6.8 6.8z",
    },
  },
  {
    section: "investments",
    href: "/investments",
    label: "Invest",
    icon: {
      shape: "M16 2H8a6 6 0 0 0-6 6v8a6 6 0 0 0 6 6h8a6 6 0 0 0 6-6V8a6 6 0 0 0-6-6",
      cut: "M7.7 13a1.5 1.5 0 0 1 1.5 1.5v2a1.5 1.5 0 0 1-3 0v-2A1.5 1.5 0 0 1 7.7 13M12 10a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-3 0v-5A1.5 1.5 0 0 1 12 10m4.3-3.5A1.5 1.5 0 0 1 17.8 8v8.5a1.5 1.5 0 0 1-3 0V8a1.5 1.5 0 0 1 1.5-1.5",
    },
  },
  {
    section: "chat",
    href: "/chat",
    label: "Alfred",
    icon: {
      shape: "M12 2.5c5.5 0 10 3.9 10 8.8S17.5 20 12 20c-1.2 0-2.4-.2-3.5-.5l-3.7 1.9c-.6.3-1.2-.2-1.1-.8l.6-3.1A8.3 8.3 0 0 1 2 11.3c0-4.9 4.5-8.8 10-8.8",
      cut: "M8.6 9.5a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4m6.8 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4",
    },
  },
  {
    section: "settings",
    href: "/settings",
    label: "Settings",
    icon: {
      shape: "M10.3 2.3a1.8 1.8 0 0 1 3.4 0l.4 1.2c.3.8 1.2 1.2 2 .9l1.1-.6a1.8 1.8 0 0 1 2.4 2.4L19 7.3c-.4.8 0 1.7.9 2l1.2.4a1.8 1.8 0 0 1 0 3.4l-1.2.4c-.8.3-1.2 1.2-.9 2l.6 1.1a1.8 1.8 0 0 1-2.4 2.4l-1.1-.6c-.8-.4-1.7 0-2 .9l-.4 1.2a1.8 1.8 0 0 1-3.4 0l-.4-1.2c-.3-.8-1.2-1.2-2-.9l-1.1.6a1.8 1.8 0 0 1-2.4-2.4l.6-1.1c.4-.8 0-1.7-.9-2l-1.2-.4a1.8 1.8 0 0 1 0-3.4l1.2-.4c.8-.3 1.2-1.2.9-2l-.6-1.1a1.8 1.8 0 0 1 2.4-2.4l1.1.6c.8.4 1.7 0 2-.9z",
      cut: "M12 15.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8",
    },
  },
];

function Icon({ children, className = "size-[18px]" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

export function NavIcon({ icon }: { icon: typeof NAV[number]["icon"] }) {
  return (
    <svg viewBox="0 0 24 24" className="alfred-navIcon" aria-hidden="true">
      <path d={icon.shape} fill="currentColor" />
      <path d={icon.cut} className="alfred-navIcon-cut" />
    </svg>
  );
}

export function AlfredMark({ size = "size-8" }: { size?: string }) {
  return <AlfredAvatar sizeClass={size} alt="" sizes="96px" loading="eager" />;
}

export type Appearance = "light" | "dark";

function subscribeAppearance(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

/** Light is the default; dark is a per-device choice kept in localStorage. */
export function useAppearance(): [Appearance, (next: Appearance) => void] {
  const current = useSyncExternalStore(
    subscribeAppearance,
    () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"),
    () => "light" as const,
  );
  const set = (next: Appearance) => {
    void serializeBrowserPreferenceWrite(() => {
      if (next === "dark") document.documentElement.dataset.theme = "dark";
      else delete document.documentElement.dataset.theme;
      try { localStorage.setItem("alfred-appearance", next); }
      catch { /* Private browsing can block storage; the choice still applies for this visit. */ }
    }).catch(() => { /* A failed coordination request leaves the current choice unchanged. */ });
  };
  return [current, set];
}

/** What they picked in Settings: their own choice, or "system" to match the phone (nothing stored). */
export type AppearanceChoice = Appearance | "system";
const APPEARANCE_EVENT = "alfred-appearance";
const PHONE_DARK = "(prefers-color-scheme: dark)";

function storedChoice(): AppearanceChoice {
  try {
    const value = localStorage.getItem("alfred-appearance");
    return value === "light" || value === "dark" ? value : "system";
  } catch { return "system"; }
}

function subscribeChoice(onChange: () => void) {
  window.addEventListener(APPEARANCE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => { window.removeEventListener(APPEARANCE_EVENT, onChange); window.removeEventListener("storage", onChange); };
}

/** Puts the page in light or dark for a choice; "system" follows the phone right now. */
function applyChoice(choice: AppearanceChoice) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia?.(PHONE_DARK).matches);
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
}

/** Light, Dark or Match my phone, kept per device. */
export function useAppearanceChoice(): [AppearanceChoice, (next: AppearanceChoice) => void] {
  const choice = useSyncExternalStore(subscribeChoice, storedChoice, () => "system" as const);
  const set = (next: AppearanceChoice) => {
    void serializeBrowserPreferenceWrite(() => {
      try {
        if (next === "system") localStorage.removeItem("alfred-appearance");
        else localStorage.setItem("alfred-appearance", next);
      } catch { /* Private browsing can block storage; the choice still applies for this visit. */ }
      applyChoice(next);
      window.dispatchEvent(new Event(APPEARANCE_EVENT));
    }).catch(() => { /* A failed coordination request leaves the current choice unchanged. */ });
  };
  return [choice, set];
}

/** While they match their phone, follow it when the phone switches between light and dark. */
function useFollowPhone() {
  useEffect(() => {
    const media = window.matchMedia?.(PHONE_DARK);
    if (!media) return;
    const follow = () => { if (storedChoice() === "system") applyChoice("system"); };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);
}

function subscribePrivacy(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-privacy"] });
  return () => observer.disconnect();
}

/** Whether monetary amounts are masked across the UI so you can open Alfred in public. */
export function usePrivacyMask(): [boolean, (next: boolean) => void] {
  const masked = useSyncExternalStore(
    subscribePrivacy,
    () => document.documentElement.dataset.privacy === "masked",
    () => false,
  );
  const set = (next: boolean) => {
    void serializeBrowserPreferenceWrite(() => {
      if (next) document.documentElement.dataset.privacy = "masked";
      else delete document.documentElement.dataset.privacy;
      try {
        if (next) localStorage.setItem("alfred-privacy", "masked");
        else localStorage.removeItem("alfred-privacy");
      } catch { /* Private browsing can block storage; the choice still applies for this visit. */ }
    }).catch(() => { /* A failed coordination request leaves the current choice unchanged. */ });
  };
  return [masked, set];
}

export function PrivacyToggle() {
  const [masked, setMasked] = usePrivacyMask();
  return (
    <button
      type="button"
      onClick={() => setMasked(!masked)}
      aria-pressed={masked}
      aria-label={masked ? "Reveal amounts" : "Hide amounts"}
      title={masked ? "Reveal amounts" : "Hide amounts"}
      className={buttonClassName({ variant: "ghost", size: "icon", className: "alfred-button--compact alfred-headerControl alfred-headerPrivacy" })}
    >
      <Icon className="size-5">
        {masked ? (
          <>
            <path d="M3 3l18 18" />
            <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
            <path d="M9.9 5.1A10.7 10.7 0 0 1 12 5c5 0 9.3 3.1 11 7-1 2.2-2.7 4.1-4.8 5.3M6.2 6.2C4.3 7.4 2.8 9.5 1 12c1.7 3.9 6 7 11 7 1.6 0 3.1-.3 4.5-.9" />
          </>
        ) : (
          <>
            <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </Icon>
    </button>
  );
}

export function AppearanceToggle() {
  const [appearance, setAppearance] = useAppearance();
  const dark = appearance === "dark";
  const label = `Switch to ${dark ? "light" : "dark"} appearance`;
  return (
    <button type="button" className={buttonClassName({ variant: "ghost", size: "icon", className: "alfred-button--compact alfred-headerControl alfred-headerAppearance" })}
      onClick={() => setAppearance(dark ? "light" : "dark")} aria-pressed={dark} aria-label={label} title={label}>
      <Icon className="size-5">{dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></> : <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />}</Icon>
    </button>
  );
}

function MutationRecoveryScreen() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <section className="alfred-mutationRecovery" role="alert">
    <h1 ref={heading} tabIndex={-1}>We couldn’t confirm that save.</h1>
    <p>{MUTATION_UNCONFIRMED_MESSAGE}</p>
    <button type="button" className={buttonClassName({ variant: "primary" })} onClick={() => window.location.reload()}>Reload latest records</button>
  </section>;
}

/** Authenticated application frame: top bar navigation on wider screens, a bottom tab bar on phones. */
const INVESTING_EVENT = "alfred-investing";
const subscribeInvesting = (onChange: () => void) => { window.addEventListener(INVESTING_EVENT, onChange); return () => window.removeEventListener(INVESTING_EVENT, onChange); };

/**
 * Whether to show the Invest tab. It's hidden for people who told Alfred they
 * don't invest. The last answer is kept per account so the tab doesn't jump on
 * every page load, and checked again once per browser session.
 */
function useInvestTab(ownerId: string | undefined, current: Section): boolean {
  const key = ownerId ? `${INVEST_CACHE_PREFIX}${ownerId}` : null;
  const read = () => { if (!key) return true; try { return localStorage.getItem(key) !== "0"; } catch { return true; } };
  const cached = useSyncExternalStore(subscribeInvesting, read, () => true);
  useEffect(() => {
    if (!key) return;
    let checked = false;
    try { checked = sessionStorage.getItem(key) === "1"; } catch { /* Check again. */ }
    if (checked) return;
    fetch("/api/onboarding", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const body = (await response.json()) as { ok?: boolean; investing?: boolean };
      if (!body.ok || typeof body.investing !== "boolean") return;
      try {
        localStorage.setItem(key, body.investing ? "1" : "0");
        sessionStorage.setItem(key, "1");
      } catch { /* Not remembered; checked again next time. */ }
      window.dispatchEvent(new Event(INVESTING_EVENT));
    }).catch(() => { /* Offline: keep the last answer. */ });
  }, [key]);
  return cached || current === "investments";
}

export function AppShell({ current, fill = false, headerAction, children, ownerId }: {
  current: Section;
  name: string;
  fill?: boolean;
  headerAction?: ReactNode;
  children: ReactNode;
  ownerId?: string;
}) {
  const chat = current === "chat";
  /** Screens already rebuilt for the redesign: white page, and no top bar on phones (the tab bar says where you are). */
  const redesigned = current === "dashboard" || current === "activity" || current === "budgets" || current === "investments" || current === "chat" || current === "settings";
  const viewport = useChatViewport(chat);
  const recoveryRequired = useSyncExternalStore(subscribeMutationRecovery, getMutationRecoverySnapshot, getMutationRecoveryServerSnapshot);
  const messages = useMessageAlerts(ownerId, current);
  const investing = useInvestTab(ownerId, current);
  useFollowPhone();
  const nav = NAV.filter((item) => item.section !== "investments" || investing);
  const navIcon = (item: typeof NAV[number]) => <span className="alfred-chatNavIcon"><NavIcon icon={item.icon} />{item.section === "chat" ? <ChatUnreadBadge count={messages.count} /> : null}</span>;
  return <div ref={viewport} className={`alfred-app${chat ? " alfred-app-chat alfred-chat-viewport" : ""}${redesigned ? " alfred-app-redesign" : ""}`}>
    <div className={`alfred-ui-pageShell${fill || chat ? " alfred-ui-fill" : ""}`}>
      <a className="alfred-ui-skip" href="#app-content">Skip to content</a>
      <header className={`alfred-ui-header${chat ? " alfred-ui-chatHeader" : ""}`}>
        <div className="alfred-ui-headerInner">
          <Link href="/" className="alfred-ui-brand"><span>Alfred</span></Link>
          {/* Wider screens navigate from the top bar; phones use the bottom tab bar below. */}
          <nav className="alfred-ui-topNav" aria-label="Main">
            {nav.map((item) => <Link key={item.section} href={item.href} aria-current={current === item.section ? "page" : undefined}>{navIcon(item)}<span>{item.label}</span></Link>)}
          </nav>
          <div className="alfred-ui-headerActions">
            {chat ? <ChatContextButton /> : null}
            {headerAction}
          </div>
        </div>
      </header>
      <main id="app-content" className="alfred-ui-main" tabIndex={-1}>{recoveryRequired ? <MutationRecoveryScreen /> : <CategoryCatalogProvider ownerId={ownerId} refreshKey={current}>{children}</CategoryCatalogProvider>}</main>
      {messages.announced && !recoveryRequired ? <ChatMessageAlert count={messages.count} dismiss={messages.dismiss} /> : null}
      <CheckinTakeover ownerId={ownerId} />
      <nav className="alfred-ui-dock" aria-label="Main (mobile)" data-count={nav.length}>
        {nav.map((item) => <Link key={item.section} href={item.href} aria-current={current === item.section ? "page" : undefined}>{navIcon(item)}<span>{item.label}</span></Link>)}
      </nav>
    </div>
  </div>;
}
