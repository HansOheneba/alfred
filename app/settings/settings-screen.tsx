"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAppearanceChoice, type AppearanceChoice } from "@/app/components/app-shell";
import { Page } from "@/app/components/form-kit";
import { UpdateIcon } from "@/app/components/update-icon";
import type { WhatsNewPost } from "@/lib/accounts/whats-new";
import type { Update } from "@/lib/whats-new";
import { BusyLabel } from "@/app/components/status";
import { Icon } from "@/app/onboarding/parts";
import type { IconName } from "@/app/onboarding/icons";
import { setHomeScreen } from "@/app/settings/actions";
import { useDeviceNotifications, type DeviceNotifications } from "@/app/settings/device-notifications";
import { SettingsIcon, type SettingsIconName } from "@/app/settings/settings-icons";
import type { AccountSettings } from "@/lib/accounts/settings-store";
import { EMAIL_OTP_LENGTH, emailOtpDigits, isEmailOtp } from "@/lib/auth/email-otp";
import { AUTOMATED_LOGGING_STATUS, lastTextLabel, type AutomatedLogging } from "@/lib/bank/automated-logging";
import { useCustomCategories, useRefreshCategories } from "@/app/components/category-catalog";
import { fallbackCategory, mergeTargets } from "@/lib/finance/category-remove";
import { allCurrencies, capitalised, currencyName, findCurrencies, flagFor } from "@/lib/finance/currency-names";
import type { CategoryRecord } from "@/lib/finance/types";
import type { ReminderStrength } from "@/lib/onboarding/answers";
import { MAX_SCREENSHOTS, type FeedbackKind } from "@/lib/feedback/send";
import { shrinkScreenshot } from "@/lib/feedback/shrink";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { HomeScreen } from "@/lib/web/home";
import "./settings-screen.css";
import { fitTime, timeBounds } from "@/lib/reminders/slot-range";

type Screen = "profile" | "email" | "password" | "currency" | "categories" | "notifications" | "start-screen" | "appearance" | "delete" | "close-account" | "feedback" | "automated-logging" | "unlink" | "turn-off" | "whats-new";

/** The currencies listed before any search; any other is a search away. */
const CURRENCIES = ["GHS", "USD", "EUR", "GBP", "NGN", "KES", "ZAR", "CAD"];

export const STRENGTHS: { value: ReminderStrength; label: string; detail: string }[] = [
  { value: "gentle", label: "Gentle", detail: "Once" },
  { value: "persistent", label: "Persistent", detail: "Every 15 min" },
  { value: "wont_let_go", label: "Won’t let go", detail: "Full screen" },
];

const APPEARANCES: { value: AppearanceChoice; label: string }[] = [{ value: "system", label: "Match my phone" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }];

const AUTOMATED_LOGGING_SETUP = "/onboarding/texts";

const HOMES: { value: HomeScreen; label: string }[] = [{ value: "chat", label: "Alfred" }, { value: "overview", label: "Home" }];

export function SettingsScreen({ initial, email: initialEmail, hasPassword: initialHasPassword, strength: initialStrength, budgetAlerts: initialBudgetAlerts = true, newsEmails: initialNewsEmails = true, milestones: initialMilestones = true, home: initialHome, start, previewDevice, automatedLogging = null }: {
  initial: AccountSettings;
  /** iPhone only: where the Send to Alfred shortcut stands. Null hides the row. */
  automatedLogging?: AutomatedLogging | null;
  /** For the design preview: whether this device's notifications show as on, instead of asking the browser. */
  previewDevice?: boolean;
  email: string;
  hasPassword: boolean;
  strength: ReminderStrength;
  budgetAlerts?: boolean;
  /** The team's news by email; off from Settings or the email's own stop link. */
  newsEmails?: boolean;
  /** The weekly goal and badges on Home and in chat. */
  milestones?: boolean;
  home: HomeScreen;
  /** For the design preview: open on one of the inner screens. */
  start?: Screen;
}) {
  const [settings, setSettings] = useState(initial);
  const [email, setEmail] = useState(initialEmail);
  const [hasPassword, setHasPassword] = useState(initialHasPassword);
  const [strength, setStrength] = useState(initialStrength);
  const [home, setHome] = useState(initialHome);
  const [budgetAlerts, setBudgetAlerts] = useState(initialBudgetAlerts);
  const [newsEmails, setNewsEmails] = useState(initialNewsEmails);
  const [milestones, setMilestones] = useState(initialMilestones);
  const [alertsError, setAlertsError] = useState("");
  const [screen, setScreen] = useState<Screen | null>(start ?? null);
  const [appearance, setAppearance] = useAppearanceChoice();
  const realDevice = useDeviceNotifications();
  const device: DeviceNotifications = previewDevice === undefined ? realDevice : { on: previewDevice, checked: true, busy: false, error: "", toggle: async () => {} };
  const [nameFirst, setNameFirst] = useState(false);
  const [logging, setLogging] = useState(automatedLogging);

  /** Saves the whole settings row with a change, the way the server expects it. */
  const save = async (change: Partial<AccountSettings>): Promise<string> => {
    const response = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...settings, ...change }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string; settings?: AccountSettings } | null;
    if (response?.ok && reply?.ok && reply.settings) {
      setSettings(reply.settings);
      return "";
    }
    return response?.status === 400 && reply?.text ? reply.text : "Couldn’t save";
  };

  /** Saves a switch straight away and puts it back if the save fails. */
  const flip = async (key: "budgetAlerts" | "newsEmails" | "milestones", next: boolean, set: (on: boolean) => void) => {
    set(next);
    setAlertsError("");
    const response = await fetch("/api/settings/reminders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ [key]: next }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    if (!response?.ok || !reply?.ok) {
      set(!next);
      setAlertsError(reply?.text ?? "Couldn’t save");
    }
  };

  const close = () => setScreen(null);
  const name = settings.preferredName.trim();

  return (
    <div className="alfred-prefs">
      <section className="group me" aria-label="Your profile">
        <button type="button" className={`profile${name ? "" : " unnamed"}`} onClick={() => { setNameFirst(!name); setScreen("profile"); }}>
          <span className="avatar" aria-hidden="true"><Icon name="user" /></span>
          <span className="who">
            <b>{name || "Add your name"}</b>
            <small>{email}</small>
          </span>
          <span className="go"><Icon name="caret-right" /></span>
          <span className="edit">Edit my details</span>
        </button>
      </section>

      <Group title="Your money">
        <Row icon="coins" label="Currency" value={settings.currency} onClick={() => setScreen("currency")} />
        <Row icon="tag" label="Categories" onClick={() => setScreen("categories")} />
      </Group>

      <Group title="Alfred">
        {logging ? <Row icon="chat-circle-dots" label="Automated logging" value={AUTOMATED_LOGGING_STATUS[logging.status]} onClick={() => setScreen("automated-logging")} /> : null}
        <Row own="bell-ringing" label="Notifications" value={notificationsStatus(device)} onClick={() => setScreen("notifications")} />
      </Group>

      <Group title="App">
        <Row icon="house" label="Start screen" value={HOMES.find((item) => item.value === home)?.label} onClick={() => setScreen("start-screen")} />
        <Row own="moon" label="Appearance" value={APPEARANCES.find((item) => item.value === appearance)?.label} onClick={() => setScreen("appearance")} />
      </Group>

      <Group title="Your data">
        <Row own="download" label="Download my data" href="/api/account/export" download />
        <Row icon="lightning" label="What’s new" onClick={() => setScreen("whats-new")} />
        <Row icon="info" label="Help and feedback" onClick={() => setScreen("feedback")} />
        <li>
          <form action="/api/sign-out" method="post">
            <button type="submit" className="row">
              <Glyph><SettingsIcon name="sign-out" /></Glyph>
              <span className="label">Log out</span>
            </button>
          </form>
        </li>
        <li>
          <button type="button" className="row danger" onClick={() => setScreen("delete")}>
            <Glyph><SettingsIcon name="trash" /></Glyph>
            <span className="label">Delete my data</span>
          </button>
        </li>
      </Group>
      {screen === "delete" ? <DeleteDataPage onBack={close} /> : null}
      {logging && (screen === "automated-logging" || screen === "unlink" || screen === "turn-off") ? (
        <AutomatedLoggingPage logging={logging} timeZone={settings.timezone} onBack={close} onUnlink={() => setScreen("unlink")} onTurnOff={() => setScreen("turn-off")} />
      ) : null}
      {screen === "unlink" ? <UnlinkPage onBack={() => setScreen("automated-logging")} onDone={(next) => { setLogging(next); setScreen("automated-logging"); }} /> : null}
      {screen === "turn-off" ? <TurnOffPage onBack={() => setScreen("automated-logging")} onDone={() => { setLogging({ status: "not_set_up" }); setScreen("automated-logging"); }} /> : null}
      {screen === "feedback" ? <FeedbackPage onBack={close} /> : null}
      {screen === "whats-new" ? <WhatsNewPage onBack={close} /> : null}

      {screen === "profile" ? (
        <ProfilePage name={name} focusName={nameFirst} email={email} hasPassword={hasPassword} onBack={close} onSave={(preferredName) => save({ preferredName })} onEmail={() => setScreen("email")} onPassword={() => setScreen("password")} onCloseAccount={() => setScreen("close-account")} />
      ) : null}
      {screen === "close-account" ? <CloseAccountPage onBack={() => setScreen("profile")} /> : null}
      {screen === "email" ? <EmailPage current={email} onBack={() => setScreen("profile")} onChanged={(next) => { setEmail(next); setScreen("profile"); }} /> : null}
      {screen === "password" ? <PasswordPage adding={!hasPassword} email={email} onBack={() => setScreen("profile")} onSaved={() => { setHasPassword(true); setScreen("profile"); }} /> : null}
      {screen === "currency" ? (
        <CurrencyPage value={settings.currency} onBack={close} onPick={(currency) => save({ currency })} />
      ) : null}
      {screen === "categories" ? <CategoriesPage onBack={close} /> : null}
      {screen === "notifications" ? (
        <NotificationsPage
          device={device}
          settings={settings}
          strength={strength}
          budgetAlerts={budgetAlerts}
          alertsError={alertsError}
          onBack={close}
          onStrength={setStrength}
          onBudgetAlerts={() => void flip("budgetAlerts", !budgetAlerts, setBudgetAlerts)}
          newsEmails={newsEmails}
          onNewsEmails={() => void flip("newsEmails", !newsEmails, setNewsEmails)}
          milestones={milestones}
          onMilestones={() => void flip("milestones", !milestones, setMilestones)}
          onSave={save}
        />
      ) : null}
      {screen === "start-screen" ? (
        <ChoicePage
          title="Start screen"
          value={home}
          options={HOMES}
          onBack={close}
          onPick={async (next) => {
            try { setHome(await setHomeScreen(next)); return ""; }
            catch { return "Couldn’t save"; }
          }}
        />
      ) : null}
      {screen === "appearance" ? (
        <ChoicePage
          title="Appearance"
          value={appearance}
          options={APPEARANCES}
          onBack={close}
          onPick={async (next) => { setAppearance(next); return ""; }}
        />
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="group" aria-label={title}>
      <h2>{title}</h2>
      <ul className="card">{children}</ul>
    </section>
  );
}

/** A row's icon: plain, in the secondary text colour. */
function Glyph({ children }: { children: ReactNode }) {
  return <span className="glyph" aria-hidden="true">{children}</span>;
}

/** The Notifications row's status: whether this device can get anything at all, once that's known. */
export function notificationsStatus(device: Pick<DeviceNotifications, "on" | "checked">): string | undefined {
  return device.checked ? (device.on ? "On" : "Off") : undefined;
}

function Row({ icon, own, label, value, onClick, href, download }: {
  icon?: IconName;
  own?: SettingsIconName;
  label: string;
  value?: string;
  onClick?: () => void;
  href?: string;
  download?: boolean;
}) {
  const inner = (
    <>
      <Glyph>{own ? <SettingsIcon name={own} /> : icon ? <Icon name={icon} /> : null}</Glyph>
      <span className="label">{label}</span>
      {value ? <span className="value">{value}</span> : null}
      <span className="chev"><Icon name="caret-right" /></span>
    </>
  );
  return (
    <li>
      {href ? (download ? <a className="row" href={href} download>{inner}</a> : <Link className="row" href={href}>{inner}</Link>) : <button type="button" className="row" onClick={onClick}>{inner}</button>}
    </li>
  );
}

/** Phones go back with the arrow on the left; on the web the page is a dialog that closes with the cross on the right. */
function Top({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="top start">
      <button type="button" className="round big back" aria-label="Back" onClick={onBack}><Icon name="caret-left" /></button>
      <h2>{title}</h2>
      <button type="button" className="close" aria-label="Close" onClick={onBack}><Icon name="x" /></button>
    </div>
  );
}

/** A week, then months: "This week", "November", and "November 2025" once it's another year. */
export function whatsNewGroups(posts: readonly WhatsNewPost[], now: Date): { label: string; items: (Update & { key: string; date: string; isNew: boolean })[] }[] {
  const week = now.getTime() - 7 * 86_400_000;
  const groups: { label: string; items: (Update & { key: string; date: string; isNew: boolean })[] }[] = [];
  posts.forEach((post, postIndex) => {
    const at = new Date(post.postedAt);
    const label = at.getTime() >= week ? "This week" : at.toLocaleDateString("en-GB", { month: "long", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
    const group = groups.at(-1)?.label === label ? groups.at(-1)! : (groups.push({ label, items: [] }), groups.at(-1)!);
    const date = at.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    post.updates.forEach((update, index) => group.items.push({ ...update, key: `${post.id}-${index}`, date, isNew: postIndex === 0 && index === 0 && at.getTime() >= week }));
  });
  return groups;
}

/** "What's new" (Figma "What's new · page"): every update the team has posted, newest first, grouped by week and month. */
export function WhatsNewPage({ onBack, request = fetch, now = new Date() }: { onBack: () => void; request?: typeof fetch; now?: Date }) {
  const [posts, setPosts] = useState<WhatsNewPost[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const response = await request("/api/whats-new").catch(() => null);
      const reply = await response?.json().catch(() => null) as { ok?: boolean; posts?: WhatsNewPost[] } | null;
      if (!live) return;
      if (response?.ok && reply?.ok && reply.posts) setPosts(reply.posts); else setFailed(true);
    })();
    return () => { live = false; };
  }, [request]);
  return (
    <Page label="What’s new" onEscape={onBack}>
      <Top title="What’s new" onBack={onBack} />
      {failed ? <p className="whats-new-empty" role="alert">Couldn’t load what’s new. Try again.</p> : null}
      {posts && !posts.length ? <p className="whats-new-empty">Nothing new yet.</p> : null}
      {posts ? whatsNewGroups(posts, now).map((group) => (
        <Group key={group.label} title={group.label}>
          {group.items.map((item) => (
            <li key={item.key} className="whats-new-item">
              <span className="whats-new-icon" aria-hidden="true"><UpdateIcon name={item.icon} /></span>
              <span className="whats-new-text">
                <span className="whats-new-top">
                  <b>{item.heading}</b>
                  {item.isNew ? <span className="whats-new-pill">New</span> : null}
                  <small>{item.date}</small>
                </span>
                {item.line ? <span className="whats-new-line">{item.line}</span> : null}
              </span>
            </li>
          ))}
        </Group>
      )) : null}
    </Page>
  );
}

/** Asks once before something that can't simply be taken back. `onConfirm` returns what went wrong, or "" once it's done. */
function Confirm({ title, icon, text, action, onBack, onConfirm }: {
  title: string;
  icon: ReactNode;
  text: string;
  action: string;
  onBack: () => void;
  onConfirm: () => Promise<string>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    const problem = await onConfirm();
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  };
  return (
    <Page label={title} className="delete-data" onClose={busy ? undefined : onBack}>
      <span className="tile-lg danger" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      <Problem text={error} />
      <div className="choices">
        <button type="button" className="btn keep" onClick={onBack} disabled={busy}>Cancel</button>
        <button type="button" className="btn go" onClick={() => void go()} disabled={busy} aria-busy={busy}><BusyLabel busy={busy}>{action}</BusyLabel></button>
      </div>
    </Page>
  );
}

/** One call to Alfred's API: `problem` is "" when it worked, else what to say. */
async function callApi(url: string, method: string, failed: string): Promise<{ problem: string; body: Record<string, unknown> | null }> {
  const response = await fetch(url, { method }).catch(() => null);
  const body = (await response?.json().catch(() => null)) as ({ ok?: boolean; text?: string } & Record<string, unknown>) | null;
  return response?.ok && body?.ok ? { problem: "", body } : { problem: typeof body?.text === "string" && body.text ? body.text : failed, body: null };
}

/** "Delete my data": asks once, then clears everything they logged and starts them fresh ("Web / Settings · Delete my data · Confirm"). */
function DeleteDataPage({ onBack }: { onBack: () => void }) {
  return (
    <Confirm
      title="Delete all your data?"
      icon={<SettingsIcon name="trash" />}
      text="Every payment, budget and chat with Alfred goes for good, and you start fresh. Your account and settings stay."
      action="Delete everything"
      onBack={onBack}
      onConfirm={async () => {
        const { problem } = await callApi("/api/account/data", "DELETE", "Your data could not be deleted. Nothing was changed, so try again.");
        // A full load, so every page is fresh and nothing deleted shows from before. A soft push followed by a
        // refresh could reload Settings instead and leave this page stuck spinning.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose, see above.
        if (!problem) window.location.assign("/dashboard");
        return problem;
      }}
    />
  );
}

function CloseAccountPage({ onBack }: { onBack: () => void }) {
  return (
    <Confirm
      title="Close your account?"
      icon={<Icon name="user" />}
      text="Your account and everything in it go for good: every payment, budget and chat, your settings and any feedback you sent. You can’t undo this."
      action="Close my account"
      onBack={onBack}
      onConfirm={async () => {
        const { problem } = await callApi("/api/account", "DELETE", "Your account couldn’t be closed. Try again.");
        if (!problem) window.location.replace("/");
        return problem;
      }}
    />
  );
}

/** "Automated logging" (Figma "Mobile / Automated logging"): where the Send to Alfred shortcut stands, and the ways to fix or stop it. */
export function AutomatedLoggingPage({ logging, timeZone, now = new Date(), onBack, onUnlink, onTurnOff }: {
  logging: AutomatedLogging;
  timeZone: string;
  now?: Date;
  onBack: () => void;
  onUnlink: () => void;
  onTurnOff: () => void;
}) {
  const [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  // A new key and the Link to my account address that hands it to the shortcut, as in setup.
  const linkAgain = async () => {
    setError("");
    setLinking(true);
    const { problem, body } = await callApi("/api/bank/token", "POST", "Alfred couldn't link your shortcut. Try again.");
    if (problem || typeof body?.link !== "string") {
      setError(problem || "Alfred couldn't link your shortcut. Try again.");
      setLinking(false);
      return;
    }
    window.location.href = body.link;
  };
  const status = AUTOMATED_LOGGING_STATUS[logging.status];
  return (
    <Page label="Automated logging" onEscape={onBack}>
      <Top title="Automated logging" onBack={onBack} />
      <ul className="card">
        <li className="row slim">
          <span className="label">Status</span>
          <span className={logging.status === "on" ? "value good" : "value"}>{status}</span>
        </li>
        {logging.status === "on" || (logging.status === "not_linked" && logging.lastText) ? (
          <li className="row slim">
            <span className="label">Last text</span>
            <span className="value">{logging.lastText ? lastTextLabel(logging.lastText, now, timeZone) : "None yet"}</span>
          </li>
        ) : null}
      </ul>
      {logging.status === "not_set_up" ? (
        <ul className="card">
          <Line label="Set up" href={AUTOMATED_LOGGING_SETUP} />
        </ul>
      ) : (
        <>
          <ul className="card">
            <li className="row slim">
              <span className="label">This iPhone</span>
              <span className="value">{logging.status === "on" ? "Linked" : "Not linked"}</span>
            </li>
            <Line label="Link again" onClick={() => void linkAgain()} disabled={linking} />
            {logging.status === "on" ? <Line label="Unlink" danger onClick={onUnlink} /> : null}
          </ul>
          <ul className="card">
            <Line label="Set up again" href={AUTOMATED_LOGGING_SETUP} />
            <Line label="Turn off" danger onClick={onTurnOff} />
          </ul>
        </>
      )}
      <Problem text={error} />
    </Page>
  );
}

/** A plain row with no icon: a link or button with a chevron, or a red action without one. */
function Line({ label, href, onClick, danger = false, disabled = false }: { label: string; href?: string; onClick?: () => void; danger?: boolean; disabled?: boolean }) {
  const inner = (
    <>
      <span className="label">{label}</span>
      {danger ? null : <span className="chev"><Icon name="caret-right" /></span>}
    </>
  );
  const className = danger ? "row slim danger" : "row slim";
  return <li>{href ? <Link className={className} href={href}>{inner}</Link> : <button type="button" className={className} onClick={onClick} disabled={disabled}>{inner}</button>}</li>;
}

function UnlinkPage({ onBack, onDone }: { onBack: () => void; onDone: (next: AutomatedLogging) => void }) {
  return (
    <Confirm
      title="Unlink this iPhone?"
      icon={<Icon name="device-mobile" />}
      text="Payment texts from this iPhone stop coming to Alfred until you link it again."
      action="Unlink"
      onBack={onBack}
      onConfirm={async () => {
        const { problem, body } = await callApi("/api/bank/automation/unlink", "POST", "Alfred couldn't unlink this iPhone. Try again.");
        if (!problem) onDone(body?.logging as AutomatedLogging);
        return problem;
      }}
    />
  );
}

function TurnOffPage({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  return (
    <Confirm
      title="Turn off automated logging?"
      icon={<Icon name="chat-circle-dots" />}
      text="Alfred stops taking payment texts. Delete the automation in the Shortcuts app on your iPhone too."
      action="Turn off"
      onBack={onBack}
      onConfirm={async () => {
        const { problem } = await callApi("/api/bank/token", "DELETE", "Alfred couldn't turn off automated logging. Try again.");
        if (!problem) onDone();
        return problem;
      }}
    />
  );
}

const FEEDBACK_KINDS: { value: FeedbackKind; label: string }[] = [
  { value: "broke", label: "Something broke" },
  { value: "confusing", label: "Confusing" },
  { value: "idea", label: "An idea" },
];
const FEEDBACK_FAILED = "That didn’t go through. Try again.";

type Shot = { id: number; blob: Blob; url: string };

/** "Help and feedback": what happened, what it's about and up to three screenshots ("Mobile / Help and feedback" frames). */
export function FeedbackPage({ onBack, request = fetch }: { onBack: () => void; request?: typeof fetch }) {
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [body, setBody] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const urls = useRef<string[]>([]);
  useEffect(() => () => { for (const url of urls.current) URL.revokeObjectURL(url); }, []);

  const add = async (files: File[]) => {
    setError("");
    setAdding(true);
    const room = MAX_SCREENSHOTS - shots.length;
    const added: Shot[] = [];
    let unreadable = false;
    for (const file of files.slice(0, room)) {
      const blob = await shrinkScreenshot(file);
      if (!blob) { unreadable = true; continue; }
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      added.push({ id: nextId.current++, blob, url });
    }
    setShots((current) => [...current, ...added].slice(0, MAX_SCREENSHOTS));
    setAdding(false);
    if (unreadable) setError("That picture couldn’t be added. Try a screenshot instead.");
    else if (files.length > room) setError(`Add up to ${MAX_SCREENSHOTS} screenshots.`);
  };

  const remove = (id: number) => {
    setError("");
    setShots((current) => current.filter((shot) => {
      if (shot.id !== id) return true;
      URL.revokeObjectURL(shot.url);
      return false;
    }));
  };

  const send = async () => {
    setBusy(true);
    setError("");
    const form = new FormData();
    if (kind) form.set("kind", kind);
    form.set("body", body.trim());
    shots.forEach((shot, index) => form.append("screenshot", shot.blob, `screenshot-${index + 1}.jpg`));
    const response = await request("/api/feedback", { method: "POST", body: form }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && reply?.ok) {
      setSent(true);
      return;
    }
    setFailed(true);
    setError(reply?.text || FEEDBACK_FAILED);
  };

  if (sent) {
    return (
      <Page label="Help and feedback" onEscape={onBack}>
        <Top title="Help and feedback" onBack={onBack} />
        <div className="grow" />
        <div className="feedback-sent" role="status">
          <span className="tick" aria-hidden="true"><Icon name="check" /></span>
          <h3>Sent. Thank you!</h3>
        </div>
        <div className="grow" />
        <div className="foot">
          <button type="button" className="btn" autoFocus onClick={onBack}>Done</button>
        </div>
      </Page>
    );
  }

  return (
    <Page label="Help and feedback" onEscape={onBack}>
      <Top title="Help and feedback" onBack={onBack} />
      <div className="field-block">
        <span id="feedback-kind">What’s it about</span>
        <div className="kinds" role="radiogroup" aria-labelledby="feedback-kind">
          {FEEDBACK_KINDS.map((option) => (
            <button key={option.value} type="button" className="kind" role="radio" aria-checked={kind === option.value} onClick={() => setKind(kind === option.value ? null : option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <label className="field-block">
        <span>What happened</span>
        <textarea className="feedback-text" value={body} maxLength={4000} rows={5} placeholder="Tell us what you saw" onChange={(event) => setBody(event.target.value)} />
      </label>
      <div className="field-block">
        <span id="feedback-shots">Screenshots</span>
        <ul className="shots" aria-labelledby="feedback-shots">
          {shots.map((shot, index) => (
            <li key={shot.id} className="shot">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a picture that hasn't been uploaded */}
              <img src={shot.url} alt={`Screenshot ${index + 1}`} />
              <button type="button" className="remove" aria-label={`Remove screenshot ${index + 1}`} onClick={() => remove(shot.id)}><Icon name="x" /></button>
            </li>
          ))}
          {shots.length < MAX_SCREENSHOTS ? (
            <li>
              <button type="button" className="add-shot" disabled={adding} onClick={() => picker.current?.click()}>
                <Icon name="plus" />
                <span>Add</span>
              </button>
            </li>
          ) : null}
        </ul>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void add(files);
          }}
        />
      </div>
      <div className="grow" />
      <Problem text={error} />
      <div className="foot">
        <button type="button" className="btn cancel" onClick={onBack}>Cancel</button>
        <button type="button" className="btn" disabled={busy || adding || !body.trim()} aria-busy={busy} onClick={() => void send()}>
          <BusyLabel busy={busy}>{failed ? "Try again" : "Send"}</BusyLabel>
        </button>
      </div>
    </Page>
  );
}

function Problem({ text }: { text: string }) {
  return text ? <p className="problem" role="alert">{text}</p> : null;
}

function ProfilePage({ name: savedName, focusName = false, email, hasPassword, onBack, onSave, onEmail, onPassword, onCloseAccount }: {
  name: string;
  /** Opened from "Add your name": the cursor starts in the name field. */
  focusName?: boolean;
  email: string;
  hasPassword: boolean;
  onBack: () => void;
  onSave: (name: string) => Promise<string>;
  onEmail: () => void;
  onPassword: () => void;
  onCloseAccount: () => void;
}) {
  const [name, setName] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = name.trim() !== savedName && name.trim().length > 0;
  return (
    <Page label="Your profile" onEscape={onBack}>
      <Top title="Your profile" onBack={onBack} />
      <div className="photo"><span className="avatar big" aria-hidden="true"><Icon name="user" /></span></div>
      <label className="field-block">
        <span>Your name</span>
        <input value={name} maxLength={80} autoComplete="name" autoFocus={focusName} onChange={(event) => setName(event.target.value)} />
      </label>
      <section className="group" aria-label="Signing in">
        <h2>Signing in</h2>
        <ul className="card">
          <li><button type="button" className="row slim" onClick={onEmail}><span className="label">Email</span><span className="value">{email}</span><span className="chev"><Icon name="caret-right" /></span></button></li>
          <li><button type="button" className="row slim" onClick={onPassword}><span className="label">Password</span><span className="value">{hasPassword ? "Change" : "Add a password"}</span><span className="chev"><Icon name="caret-right" /></span></button></li>
        </ul>
      </section>
      <div className="grow" />
      <Problem text={error} />
      <div className="foot">
        <button type="button" className="close-account" onClick={onCloseAccount}>Close my account</button>
        <button type="button" className="btn cancel" onClick={onBack}>Cancel</button>
        <button
          type="button"
          className="btn"
          disabled={!changed || busy}
          aria-busy={busy}
          onClick={async () => {
            setBusy(true);
            const problem = await onSave(name.trim());
            setBusy(false);
            setError(problem);
            if (!problem) onBack();
          }}
        >
          <BusyLabel busy={busy}><span>Save<span className="web-only"> changes</span></span></BusyLabel>
        </button>
      </div>
    </Page>
  );
}

function EmailPage({ current, onBack, onChanged }: { current: string; onBack: () => void; onChanged: (email: string) => void }) {
  const [email, setEmail] = useState("");
  // The new email a code was sent for, and whose inbox it went to: the current one first, then the new one.
  const [sentTo, setSentTo] = useState("");
  const [step, setStep] = useState<"current" | "new">("current");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clean = email.trim().toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) && clean !== current.toLowerCase();

  const ask = async (body: { email: string; code?: string }) => {
    const response = await fetch("/api/account/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string; step?: string } | null;
    return response?.ok && reply?.ok ? { ok: true as const, step: reply.step } : { ok: false as const, text: reply?.text };
  };

  const send = async () => {
    setBusy(true);
    setError("");
    const reply = await ask({ email: clean });
    setBusy(false);
    if (reply.ok) {
      setSentTo(clean);
      setStep("current");
      setCode("");
    } else setError(reply.text ?? "Couldn’t send a code");
  };

  const confirmCurrent = async () => {
    setBusy(true);
    setError("");
    const reply = await ask({ email: sentTo, code });
    setBusy(false);
    if (reply.ok && reply.step === "new") {
      setStep("new");
      setCode("");
    } else setError(reply.ok ? "Couldn’t send a code" : reply.text ?? "Couldn’t send a code");
  };

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const { error: wrong } = await createSupabaseBrowserClient().auth.verifyOtp({ email: sentTo, token: code, type: "email_change" });
      if (wrong) setError(/expired|invalid/i.test(wrong.message) ? "That code didn’t work. Check it or send a new one." : "Couldn’t change your email");
      else onChanged(sentTo);
    } catch {
      setError("Couldn’t change your email");
    } finally {
      setBusy(false);
    }
  };

  const waiting = sentTo !== "" && sentTo === clean;
  return (
    <Page label="Change email" onEscape={onBack}>
      <Top title="Change email" onBack={onBack} />
      <label className="field-block">
        <span>New email</span>
        <input type="email" inputMode="email" autoComplete="email" autoFocus value={email} maxLength={320} onChange={(event) => setEmail(event.target.value)} />
      </label>
      {waiting ? (
        <div className="field-block">
          <span id="code-label">{step === "current" ? `Code from ${current}` : "Code from your new email"}</span>
          <CodeBoxes key={step} value={code} onChange={setCode} labelledBy="code-label" />
          <button type="button" className="link" disabled={busy} onClick={() => void send()}>Send a new code</button>
        </div>
      ) : null}
      <div className="grow" />
      <Problem text={error} />
      {!waiting
        ? <button type="button" className="btn" disabled={busy || !valid} aria-busy={busy} onClick={() => void send()}><BusyLabel busy={busy}>Send code</BusyLabel></button>
        : step === "current"
          ? <button type="button" className="btn" disabled={busy || !isEmailOtp(code)} aria-busy={busy} onClick={() => void confirmCurrent()}><BusyLabel busy={busy}>Continue</BusyLabel></button>
          : <button type="button" className="btn" disabled={busy || !isEmailOtp(code)} aria-busy={busy} onClick={() => void confirm()}><BusyLabel busy={busy}>Change email</BusyLabel></button>}
    </Page>
  );
}

/** One box per code digit over one input, so typing, pasting and the phone's code suggestion all just work. */
export function CodeBoxes({ value, onChange, labelledBy }: { value: string; onChange: (value: string) => void; labelledBy: string }) {
  return (
    <div className="code">
      <input
        aria-labelledby={labelledBy}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        maxLength={EMAIL_OTP_LENGTH}
        value={value}
        onChange={(event) => onChange(emailOtpDigits(event.target.value))}
      />
      {Array.from({ length: EMAIL_OTP_LENGTH }, (_, index) => <span key={index} className={index === Math.min(value.length, EMAIL_OTP_LENGTH - 1) ? "next" : undefined} aria-hidden="true">{value[index] ?? ""}</span>)}
    </div>
  );
}

function PasswordPage({ adding, email, onBack, onSaved }: { adding: boolean; email: string; onBack: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [shown, setShown] = useState({ first: false, second: false });
  // Signed in a while ago, the server first sends a code to their inbox.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = adding ? "Add a password" : "Change password";

  const save = async (withCode: boolean) => {
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters");
    if (password !== again) return setError("Those don’t match");
    setBusy(true);
    try {
      const response = await fetch("/api/account/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(withCode ? { password, code } : { password }) });
      const reply = await response.json().catch(() => null) as { ok?: boolean; step?: string; text?: string } | null;
      if (response.ok && reply?.ok && reply.step === "code") {
        setNeedsCode(true);
        setCode("");
      } else if (response.ok && reply?.ok) {
        // The session still carries the old details until it refreshes.
        await createSupabaseBrowserClient().auth.refreshSession().catch(() => undefined);
        onSaved();
      } else setError(reply?.text ?? "Couldn’t save");
    } catch {
      setError("Couldn’t save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page label={title} onEscape={onBack}>
      <Top title={title} onBack={onBack} />
      <Secret label="New password" value={password} shown={shown.first} onChange={setPassword} onShow={() => setShown({ ...shown, first: !shown.first })} autoFocus rules={<PasswordRules password={password} />} />
      <Secret label="Type it again" value={again} shown={shown.second} onChange={setAgain} onShow={() => setShown({ ...shown, second: !shown.second })} />
      {needsCode ? (
        <div className="field-block">
          <span id="password-code-label">{`Code from ${email}`}</span>
          <CodeBoxes value={code} onChange={setCode} labelledBy="password-code-label" />
          <button type="button" className="link" disabled={busy} onClick={() => void save(false)}>Send a new code</button>
        </div>
      ) : null}
      <div className="grow" />
      <Problem text={error} />
      <button type="button" className="btn" disabled={busy || !password || !again || (needsCode && !isEmailOtp(code))} aria-busy={busy} onClick={() => void save(needsCode)}><BusyLabel busy={busy}>Save password</BusyLabel></button>
    </Page>
  );
}

/** What a new password needs, shown under the field from the start and ticked off as it's met. */
export const PASSWORD_RULES: { text: string; met: (password: string) => boolean }[] = [
  { text: "At least 8 characters", met: (password) => password.length >= 8 },
];

export function PasswordRules({ password }: { password: string }) {
  return (
    <ul className="password-rules" id="password-rules">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.met(password);
        return <li key={rule.text} className={met ? "met" : undefined}><Icon name={met ? "check" : "info"} />{rule.text}</li>;
      })}
    </ul>
  );
}

function Secret({ label, value, shown, onChange, onShow, autoFocus, rules }: { label: string; value: string; shown: boolean; onChange: (value: string) => void; onShow: () => void; autoFocus?: boolean; rules?: ReactNode }) {
  return (
    <div className="field-block">
      <span>{label}</span>
      <span className="secret">
        <input aria-label={label} aria-describedby={rules ? "password-rules" : undefined} type={shown ? "text" : "password"} autoComplete="new-password" autoFocus={autoFocus} value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={shown} onClick={onShow}><SettingsIcon name="eye" /></button>
      </span>
      {rules}
    </div>
  );
}

/** Currency: the usual few with their flags, and a search across every currency, as in onboarding. */
function CurrencyPage({ value, onBack, onPick }: { value: string; onBack: () => void; onPick: (value: string) => Promise<string> }) {
  const [picked, setPicked] = useState(value);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const all = useMemo(() => allCurrencies(CURRENCIES), []);
  const codes = search.trim() ? findCurrencies(all, search, 8) : [...new Set([picked, ...CURRENCIES])];
  const options = codes.map((code) => ({ value: code, label: capitalised(currencyName(code)), detail: code, lead: flagFor(code) ?? undefined }));
  return (
    <Page label="Currency" onEscape={onBack}>
      <Top title="Currency" onBack={onBack} />
      <label className="search-block">
        <Icon name="magnifying-glass" />
        <input type="search" value={search} placeholder="Search currencies" aria-label="Search currencies" autoComplete="off" onChange={(event) => setSearch(event.target.value)} />
      </label>
      {options.length ? (
        <Radios
          label="Currency"
          value={picked}
          options={options}
          onPick={async (next) => {
            const before = picked;
            setPicked(next);
            setSearch("");
            setError("");
            const problem = await onPick(next);
            if (problem) {
              setPicked(before);
              setError(problem);
            }
          }}
        />
      ) : <p className="empty">No currency matches “{search.trim()}”.</p>}
      <Problem text={error} />
    </Page>
  );
}

/**
 * The categories someone made themselves (or Alfred made for them), each removable. Removing one
 * asks where its payments go: Misc by default, or another category, which is how two are merged.
 */
export function CategoriesPage({ onBack, request = fetch }: { onBack: () => void; request?: typeof fetch }) {
  const custom = useCustomCategories();
  const refresh = useRefreshCategories();
  const [removing, setRemoving] = useState<CategoryRecord | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [gone, setGone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryRecord["type"]>("expense");
  const [added, setAdded] = useState<CategoryRecord[]>([]);
  const mine = [...custom, ...added.filter((item) => !custom.some((own) => own.categoryId === item.categoryId))].filter((item) => !gone.includes(item.categoryId));
  const add = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    const response = await request("/api/categories", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim(), type: kind }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string; category?: CategoryRecord } | null;
    setBusy(false);
    if (response?.ok && reply?.ok && reply.category) {
      const category = reply.category;
      setAdded((current) => [...current.filter((item) => item.categoryId !== category.categoryId), category]);
      setAdding(false);
      setName("");
      refresh();
      return;
    }
    setError(reply?.text ?? "Couldn’t add it");
  };
  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    setError("");
    const response = await request("/api/categories", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ categoryId: removing.categoryId, moveTo }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && reply?.ok) {
      setGone((current) => [...current, removing.categoryId]);
      setRemoving(null);
      refresh();
      return;
    }
    setError(reply?.text ?? "Couldn’t remove it");
  };
  if (removing) {
    const title = `Remove ${removing.name}?`;
    return (
      <Page label={title} onEscape={() => setRemoving(null)}>
        <Top title={title} onBack={() => setRemoving(null)} />
        <section className="group" aria-label="Move its payments to">
          <h2>Move its payments to</h2>
          <Radios label="Move its payments to" value={moveTo} disabled={busy} options={mergeTargets(removing, mine).map((name) => ({ value: name, label: name }))} onPick={setMoveTo} />
        </section>
        <Problem text={error} />
        <button type="button" className="btn remove-category" disabled={busy} aria-busy={busy} onClick={() => void remove()}><BusyLabel busy={busy}>Remove category</BusyLabel></button>
      </Page>
    );
  }
  if (adding) {
    const close = () => { setAdding(false); setError(""); };
    return (
      <Page label="New category" onEscape={close}>
        <Top title="New category" onBack={close} />
        <form className="add-category" onSubmit={(event) => { event.preventDefault(); void add(); }}>
          <label className="field-block">
            <span>Name</span>
            <input value={name} maxLength={40} autoComplete="off" autoFocus disabled={busy} onChange={(event) => setName(event.target.value)} />
          </label>
          <section className="group" aria-label="Kind">
            <h2>Kind</h2>
            <Radios label="Kind" value={kind} disabled={busy} options={[{ value: "expense", label: "Spending" }, { value: "income", label: "Money in" }]} onPick={setKind} />
          </section>
          <Problem text={error} />
          <button type="submit" className="btn" disabled={busy || !name.trim()} aria-busy={busy}><BusyLabel busy={busy}>Add category</BusyLabel></button>
        </form>
      </Page>
    );
  }
  return (
    <Page label="Categories" onEscape={onBack}>
      <Top title="Categories" onBack={onBack} />
      {mine.length ? (
        <ul className="card" aria-label="Your categories">
          {mine.map((item) => (
            <li key={item.categoryId}>
              <button type="button" className="row slim" aria-label={`Remove ${item.name}`} onClick={() => { setRemoving(item); setMoveTo(fallbackCategory(item.type)); setError(""); }}>
                <span className="label">{item.name}</span>
                <span className="value">{item.type === "expense" ? "Spending" : "Money in"}</span>
                <span className="go"><SettingsIcon name="trash" /></span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="none">No categories of your own yet. Add one below, or ask Alfred in chat.</p>}
      <button type="button" className="btn add-category" onClick={() => { setAdding(true); setKind("expense"); setError(""); }}><Icon name="plus" />Add a category</button>
    </Page>
  );
}

function ChoicePage<T extends string>({ title, value, options, onBack, onPick }: {
  title: string;
  value: T;
  options: { value: T; label: string; detail?: string }[];
  onBack: () => void;
  onPick: (value: T) => Promise<string>;
}) {
  const [picked, setPicked] = useState(value);
  const [error, setError] = useState("");
  return (
    <Page label={title} onEscape={onBack}>
      <Top title={title} onBack={onBack} />
      <Radios
        label={title}
        value={picked}
        options={options}
        onPick={async (next) => {
          const before = picked;
          setPicked(next);
          setError("");
          const problem = await onPick(next);
          if (problem) {
            setPicked(before);
            setError(problem);
          }
        }}
      />
      <Problem text={error} />
    </Page>
  );
}

function Radios<T extends string>({ label, value, options, onPick, disabled = false }: { label: string; value: T; options: { value: T; label: string; detail?: string; lead?: string }[]; onPick: (value: T) => void; disabled?: boolean }) {
  return (
    <ul className="card" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <li key={option.value}>
          <button type="button" className="row slim" role="radio" aria-checked={option.value === value} disabled={disabled} onClick={() => onPick(option.value)}>
            <span className="radio" aria-hidden="true" />
            {option.lead ? <span className="flag" aria-hidden="true">{option.lead}</span> : null}
            <span className="label">{option.label}</span>
            {option.detail ? <span className="value">{option.detail}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

const CHECK_INS = [
  { key: "morning", slot: "morning", label: "Morning", enabled: "morningEnabled", time: "morningTime", icon: "sun-horizon" },
  { key: "afternoon", slot: "commute", label: "Afternoon", enabled: "commuteEnabled", time: "commuteTime", icon: "sun" },
  { key: "evening", slot: "evening", label: "Evening", enabled: "eveningEnabled", time: "eveningTime", icon: "moon-stars" },
] as const;

/** "19:00" as "7:00 PM". */
function clock(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/**
 * "Notifications": one switch for whether this device can get anything, then
 * how hard reminders push, budget alerts and check-in times. With the device
 * switch off nothing can reach them, so the rest is greyed out and nothing
 * below shows as on.
 */
export function NotificationsPage({ device, settings, strength, budgetAlerts, newsEmails = true, milestones = true, alertsError, onBack, onStrength, onBudgetAlerts, onNewsEmails = () => {}, onMilestones = () => {}, onSave }: {
  device: DeviceNotifications;
  settings: AccountSettings;
  strength: ReminderStrength;
  budgetAlerts: boolean;
  alertsError: string;
  onBack: () => void;
  onStrength: (value: ReminderStrength) => void;
  onBudgetAlerts: () => void;
  newsEmails?: boolean;
  onNewsEmails?: () => void;
  milestones?: boolean;
  onMilestones?: () => void;
  onSave: (change: Partial<AccountSettings>) => Promise<string>;
}) {
  const [times, setTimes] = useState(() => Object.fromEntries(CHECK_INS.flatMap((item) => [[item.enabled, settings[item.enabled]], [item.time, settings[item.time]]])) as Pick<AccountSettings, (typeof CHECK_INS)[number]["enabled"] | (typeof CHECK_INS)[number]["time"]>);
  const [error, setError] = useState("");
  const off = !device.on;

  /** Each change saves straight away and goes back if the save fails. */
  const change = async (next: typeof times) => {
    const before = times;
    setTimes(next);
    setError("");
    const problem = await onSave(next);
    if (problem) {
      setTimes(before);
      setError(problem);
    }
  };

  const pickStrength = async (next: ReminderStrength) => {
    const before = strength;
    onStrength(next);
    setError("");
    const response = await fetch("/api/settings/reminders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ strength: next }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    if (!response?.ok || !reply?.ok) {
      onStrength(before);
      setError(reply?.text ?? "Couldn’t save");
    }
  };

  return (
    <Page label="Notifications" onEscape={onBack}>
      <Top title="Notifications" onBack={onBack} />
      <ul className="card">
        <li className="row">
          <span className="label" id="device-notifications-label">Allow notifications on this device</span>
          <button type="button" role="switch" aria-labelledby="device-notifications-label" aria-checked={device.on} aria-busy={device.busy} disabled={device.busy} className="switch-button" onClick={() => void device.toggle()}><span className="switch" aria-hidden="true" /></button>
        </li>
      </ul>
      {off && device.checked ? <p className="note">Turn on notifications to get reminders and budget alerts.</p> : null}
      <Problem text={device.error} />
      <div className={off ? "options off" : "options"} aria-disabled={off || undefined}>
        <section className="group" aria-label="Reminder strength">
          <h2>Reminder strength</h2>
          <Radios label="Reminder strength" value={strength} options={STRENGTHS} disabled={off} onPick={(next) => void pickStrength(next)} />
        </section>
        <section className="group" aria-label="Alerts">
          <h2>Alerts</h2>
          <ul className="card">
            <li className="row">
              <Glyph><Icon name="chart-pie-slice" /></Glyph>
              <span className="label" id="budget-alerts-label">Budget alerts</span>
              <button type="button" role="switch" aria-labelledby="budget-alerts-label" aria-checked={budgetAlerts && !off} disabled={off} className="switch-button" onClick={onBudgetAlerts}><span className="switch" aria-hidden="true" /></button>
            </li>
          </ul>
        </section>
        <section className="group" aria-label="Check-ins">
          <h2>Check-ins</h2>
          <ul className="card">
            {CHECK_INS.map((item) => (
              <li key={item.key} className="row check-in">
                <Glyph><Icon name={item.icon} /></Glyph>
                <span className="when">
                  <span className="label" id={`${item.key}-label`}>{item.label}</span>
                  <label className="time">
                    <span>{clock(times[item.time])}</span>
                    <input type="time" aria-label={`${item.label} time`} disabled={off} value={times[item.time]} {...timeBounds(item.slot)} onChange={(event) => { if (event.target.value) void change({ ...times, [item.time]: fitTime(item.slot, event.target.value) }); }} />
                  </label>
                </span>
                <button type="button" role="switch" aria-labelledby={`${item.key}-label`} aria-checked={times[item.enabled] && !off} disabled={off} className="switch-button" onClick={() => void change({ ...times, [item.enabled]: !times[item.enabled] })}><span className="switch" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className="group" aria-label="Email">
        <h2>Email</h2>
        <ul className="card">
          <li className="row">
            <Glyph><Icon name="envelope-simple" /></Glyph>
            <span className="label" id="news-emails-label">News from Alfred</span>
            <button type="button" role="switch" aria-labelledby="news-emails-label" aria-checked={newsEmails} className="switch-button" onClick={onNewsEmails}><span className="switch" aria-hidden="true" /></button>
          </li>
        </ul>
      </section>
      <section className="group" aria-label="Milestones">
        <h2>Milestones</h2>
        <ul className="card">
          <li className="row">
            <Glyph><Icon name="fire" /></Glyph>
            <span className="label" id="milestones-label">Weekly goal and badges</span>
            <button type="button" role="switch" aria-labelledby="milestones-label" aria-checked={milestones} className="switch-button" onClick={onMilestones}><span className="switch" aria-hidden="true" /></button>
          </li>
        </ul>
      </section>
      <Problem text={alertsError || error} />
    </Page>
  );
}
