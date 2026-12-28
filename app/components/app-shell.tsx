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
import { CheckinTakeover } from "./checkin-takeover";
import { LinkPendingIcon } from "./link-pending";
import { NAV_ICONS, type TabIcon } from "./nav-icons";
import "./app-ui.css";
import "./header-controls.css";

export type Section = "chat" | "dashboard" | "activity" | "budgets" | "accounts" | "projects" | "review" | "settings" | "missing";

const NAV: { section: Section; href: string; label: string; icon: TabIcon }[] = [
  { section: "chat", href: "/chat", label: "Alfred", icon: NAV_ICONS.chat },
  { section: "dashboard", href: "/dashboard", label: "Dashboard", icon: NAV_ICONS.dashboard },
  { section: "activity", href: "/activity", label: "Activity", icon: NAV_ICONS.activity },
  { section: "budgets", href: "/budgets", label: "Budgets", icon: NAV_ICONS.budgets },
  { section: "settings", href: "/settings", label: "Settings", icon: NAV_ICONS.settings },
];

function Icon({ children, className = "size-[18px]" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

function NavIcon({ icon, filled }: { icon: TabIcon; filled: boolean }) {
  if (filled) return (
    <svg viewBox="0 0 24 24" className="alfred-navIcon" data-icon="filled" aria-hidden="true">
      <path d={icon.filled.shape} fill="currentColor" />
      <path d={icon.filled.cut} className="alfred-navIcon-cut" />
    </svg>
  );
  return (
    <svg viewBox="0 0 24 24" className="alfred-navIcon" data-icon="outline" aria-hidden="true">
      <path d={icon.outline.stroke} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      {icon.outline.dots ? <path d={icon.outline.dots} fill="currentColor" /> : null}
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
  const redesigned = current === "missing" || current === "dashboard" || current === "activity" || current === "budgets" || current === "chat" || current === "settings";
  const viewport = useChatViewport(chat);
  const recoveryRequired = useSyncExternalStore(subscribeMutationRecovery, getMutationRecoverySnapshot, getMutationRecoveryServerSnapshot);
  const messages = useMessageAlerts(ownerId, current);
  useFollowPhone();
  const navIcon = (item: typeof NAV[number], filled: boolean) => <span className="alfred-chatNavIcon"><LinkPendingIcon className="alfred-navIcon alfred-navSpinner"><NavIcon icon={item.icon} filled={filled} /></LinkPendingIcon>{item.section === "chat" ? <ChatUnreadBadge count={messages.count} /> : null}</span>;
  return <div ref={viewport} className={`alfred-app${chat ? " alfred-app-chat alfred-chat-viewport" : ""}${redesigned ? " alfred-app-redesign" : ""}`}>
    <div className={`alfred-ui-pageShell${fill || chat ? " alfred-ui-fill" : ""}`}>
      <a className="alfred-ui-skip" href="#app-content">Skip to content</a>
      <header className={`alfred-ui-header${chat ? " alfred-ui-chatHeader" : ""}`}>
        <div className="alfred-ui-headerInner">
          <Link href="/" className="alfred-ui-brand">{redesigned ? <AlfredAvatar sizeClass="alfred-ui-brandMark" sizes="36px" loading="eager" /> : null}<span>Alfred</span></Link>
          {/* Wider screens navigate from the top bar; phones use the bottom tab bar below. */}
          <nav className="alfred-ui-topNav" aria-label="Main">
            {NAV.map((item) => <Link key={item.section} href={item.href} aria-current={current === item.section ? "page" : undefined}>{navIcon(item, true)}<span>{item.label}</span></Link>)}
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
      {/* Phones: a plain tab bar along the bottom. The open tab gets the filled icon, the others the outline one. */}
      <nav className="alfred-ui-dock" aria-label="Main (mobile)">
        {NAV.map((item) => <Link key={item.section} href={item.href} aria-current={current === item.section ? "page" : undefined}>{navIcon(item, current === item.section)}<span>{item.label}</span></Link>)}
      </nav>
    </div>
  </div>;
}
