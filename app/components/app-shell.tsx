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
import "./app-ui.css";
import "./header-controls.css";

export type Section = "chat" | "dashboard" | "activity" | "budgets" | "accounts" | "projects" | "review" | "settings" | "missing";

/** Each tab's icon pair from the design file. The open tab shows the filled one: a solid shape with light cut-in details.
 *  Closed tabs show the outline one: 1.75px strokes, plus any solid dots. */
type TabIcon = { filled: { shape: string; cut: string }; outline: { stroke: string; dots?: string } };

const NAV: { section: Section; href: string; label: string; icon: TabIcon }[] = [
  {
    section: "chat",
    href: "/chat",
    label: "Alfred",
    icon: {
      filled: {
        shape: "M12 2.5c5.5 0 10 3.9 10 8.8S17.5 20 12 20c-1.2 0-2.4-.2-3.5-.5l-3.7 1.9c-.6.3-1.2-.2-1.1-.8l.6-3.1A8.3 8.3 0 0 1 2 11.3c0-4.9 4.5-8.8 10-8.8",
        cut: "M8.6 9.5a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4m6.8 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4",
      },
      outline: {
        stroke: "M12 3.38C17.02 3.38 21.12 6.92 21.12 11.36C21.12 15.81 17.02 19.26 12 19.26C10.9 19.26 9.81 19.08 8.81 18.81L5.43 20.53C4.88 20.81 4.33 20.35 4.43 19.81L4.97 16.99C4.25 16.25 3.7 15.36 3.34 14.4C2.97 13.43 2.82 12.4 2.87 11.36C2.87 6.92 6.98 3.38 12 3.38Z",
        dots: "M10.05 11.2C10.05 12 9.4 12.65 8.6 12.65C7.8 12.65 7.15 12 7.15 11.2C7.15 10.4 7.8 9.75 8.6 9.75C9.4 9.75 10.05 10.4 10.05 11.2ZM16.85 11.2C16.85 12 16.2 12.65 15.4 12.65C14.6 12.65 13.95 12 13.95 11.2C13.95 10.4 14.6 9.75 15.4 9.75C16.2 9.75 16.85 10.4 16.85 11.2Z",
      },
    },
  },
  {
    section: "dashboard",
    href: "/dashboard",
    label: "Dashboard",
    icon: {
      filled: {
        shape: "M2 11.4c0-.9.4-1.7 1.1-2.3l7.4-6a2.4 2.4 0 0 1 3 0l7.4 6c.7.6 1.1 1.4 1.1 2.3V19a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z",
        cut: "M9.5 22v-4.5a2.5 2.5 0 0 1 5 0V22z",
      },
      outline: {
        stroke: "M2.88 11.48C2.88 10.66 3.24 9.93 3.88 9.39L10.63 3.93C11.02 3.62 11.5 3.45 12 3.45C12.5 3.45 12.98 3.62 13.37 3.93L20.12 9.39C20.76 9.93 21.13 10.66 21.13 11.48L21.13 18.4C21.12 19.12 20.84 19.81 20.32 20.33C19.81 20.84 19.11 21.12 18.39 21.12L5.61 21.12C4.89 21.12 4.19 20.84 3.68 20.33C3.16 19.81 2.88 19.12 2.88 18.4L2.88 11.48ZM9.5 21.1L9.5 17.5C9.5 16.84 9.76 16.2 10.23 15.73C10.7 15.26 11.34 15 12 15C12.66 15 13.3 15.26 13.77 15.73C14.24 16.2 14.5 16.84 14.5 17.5L14.5 21.1",
      },
    },
  },
  {
    section: "activity",
    href: "/activity",
    label: "Activity",
    icon: {
      filled: {
        shape: "M4 5a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v16.2c0 .6-.7 1-1.2.6L16.5 20l-2.3 1.8a1 1 0 0 1-1.3 0L12 21l-.9.8a1 1 0 0 1-1.3 0L7.5 20l-2.3 1.8c-.5.4-1.2 0-1.2-.6z",
        cut: "M11.9 11.4a1.1 1.1 0 0 1 0 2.2H9.1a1.1 1.1 0 0 1 0-2.2zm3-4.4a1.1 1.1 0 0 1 0 2.2H9.1a1.1 1.1 0 0 1 0-2.2z",
      },
      outline: {
        stroke: "M4.88 5.61C4.88 4.89 5.16 4.19 5.66 3.68C6.16 3.16 6.84 2.88 7.55 2.88L16.45 2.88C17.16 2.88 17.84 3.16 18.34 3.68C18.84 4.19 19.12 4.89 19.13 5.61L19.13 20.4C19.13 20.95 18.5 21.31 18.06 20.95L16.01 19.3L13.96 20.95C13.8 21.09 13.59 21.17 13.38 21.17C13.17 21.17 12.96 21.09 12.8 20.95L12 20.22L11.2 20.95C11.04 21.09 10.83 21.17 10.62 21.17C10.41 21.17 10.2 21.09 10.04 20.95L7.99 19.3L5.94 20.95C5.5 21.31 4.88 20.95 4.88 20.4L4.88 5.61ZM9.4 8.1L14.6 8.1M9.4 12.5L11.8 12.5",
      },
    },
  },
  {
    section: "budgets",
    href: "/budgets",
    label: "Budgets",
    icon: {
      filled: {
        shape: "M12 22c5.5 0 10-4.5 10-10S17.5 2 12 2 2 6.5 2 12s4.5 10 10 10",
        cut: "M12 12V5.2a6.8 6.8 0 0 1 6.8 6.8z",
      },
      outline: {
        stroke: "M12 21.13C17.02 21.13 21.13 17.02 21.13 12C21.13 6.98 17.02 2.88 12 2.88C6.98 2.88 2.88 6.98 2.88 12C2.88 17.02 6.98 21.13 12 21.13ZM12 2.9L12 12L21.1 12",
      },
    },
  },
  {
    section: "settings",
    href: "/settings",
    label: "Settings",
    icon: {
      filled: {
        shape: "M10.3 2.3a1.8 1.8 0 0 1 3.4 0l.4 1.2c.3.8 1.2 1.2 2 .9l1.1-.6a1.8 1.8 0 0 1 2.4 2.4L19 7.3c-.4.8 0 1.7.9 2l1.2.4a1.8 1.8 0 0 1 0 3.4l-1.2.4c-.8.3-1.2 1.2-.9 2l.6 1.1a1.8 1.8 0 0 1-2.4 2.4l-1.1-.6c-.8-.4-1.7 0-2 .9l-.4 1.2a1.8 1.8 0 0 1-3.4 0l-.4-1.2c-.3-.8-1.2-1.2-2-.9l-1.1.6a1.8 1.8 0 0 1-2.4-2.4l.6-1.1c.4-.8 0-1.7-.9-2l-1.2-.4a1.8 1.8 0 0 1 0-3.4l1.2-.4c.8-.3 1.2-1.2.9-2l-.6-1.1a1.8 1.8 0 0 1 2.4-2.4l1.1.6c.8.4 1.7 0 2-.9z",
        cut: "M12 15.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8",
      },
      outline: {
        stroke: "M10.44 3.07C10.56 2.75 10.77 2.47 11.05 2.27C11.32 2.07 11.66 1.97 12 1.97C12.34 1.97 12.68 2.07 12.95 2.27C13.23 2.47 13.44 2.75 13.56 3.07L13.92 4.17C14.2 4.9 15.02 5.27 15.75 4.99L16.76 4.45C17.07 4.3 17.41 4.25 17.75 4.31C18.08 4.37 18.39 4.53 18.63 4.77C18.87 5.01 19.03 5.32 19.09 5.65C19.15 5.99 19.1 6.33 18.95 6.64L18.41 7.65C18.04 8.38 18.41 9.2 19.23 9.48L20.33 9.84C20.65 9.96 20.93 10.17 21.13 10.45C21.33 10.72 21.43 11.06 21.43 11.4C21.43 11.74 21.33 12.08 21.13 12.35C20.93 12.63 20.65 12.84 20.33 12.96L19.23 13.32C18.5 13.6 18.13 14.42 18.41 15.15L18.95 16.16C19.1 16.47 19.15 16.81 19.09 17.15C19.03 17.48 18.87 17.79 18.63 18.03C18.39 18.27 18.08 18.43 17.75 18.49C17.41 18.55 17.07 18.5 16.76 18.35L15.75 17.81C15.02 17.44 14.2 17.81 13.92 18.63L13.56 19.73C13.44 20.05 13.23 20.33 12.95 20.53C12.68 20.73 12.34 20.83 12 20.83C11.66 20.83 11.32 20.73 11.05 20.53C10.77 20.33 10.56 20.05 10.44 19.73L10.08 18.63C9.8 17.9 8.98 17.53 8.25 17.81L7.24 18.35C6.93 18.5 6.59 18.55 6.25 18.49C5.92 18.43 5.61 18.27 5.37 18.03C5.13 17.79 4.97 17.48 4.91 17.15C4.85 16.81 4.9 16.47 5.05 16.16L5.59 15.15C5.96 14.42 5.59 13.6 4.77 13.32L3.67 12.96C3.35 12.84 3.07 12.63 2.87 12.35C2.67 12.08 2.57 11.74 2.57 11.4C2.57 11.06 2.67 10.72 2.87 10.45C3.07 10.17 3.35 9.96 3.67 9.84L4.77 9.48C5.5 9.2 5.87 8.38 5.59 7.65L5.05 6.64C4.9 6.33 4.85 5.99 4.91 5.65C4.97 5.32 5.13 5.01 5.37 4.77C5.61 4.53 5.92 4.37 6.25 4.31C6.59 4.25 6.93 4.3 7.24 4.45L8.25 4.99C8.98 5.36 9.8 4.99 10.08 4.17L10.44 3.07ZM14.75 12C14.75 13.52 13.52 14.75 12 14.75C10.48 14.75 9.25 13.52 9.25 12C9.25 10.48 10.48 9.25 12 9.25C13.52 9.25 14.75 10.48 14.75 12Z",
      },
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
