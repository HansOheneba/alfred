"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { useAppearanceChoice, type AppearanceChoice } from "@/app/components/app-shell";
import { Page } from "@/app/components/form-kit";
import { Icon } from "@/app/onboarding/parts";
import type { IconName } from "@/app/onboarding/icons";
import { setHomeScreen } from "@/app/settings/actions";
import { useDeviceNotifications } from "@/app/settings/device-notifications";
import { SettingsIcon, type SettingsIconName } from "@/app/settings/settings-icons";
import type { AccountSettings } from "@/lib/accounts/settings-store";
import { allCurrencies, capitalised, currencyName, findCurrencies, flagFor } from "@/lib/finance/currency-names";
import type { ReminderStrength } from "@/lib/onboarding/answers";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { HomeScreen } from "@/lib/web/home";
import "./settings-screen.css";

type Screen = "profile" | "email" | "password" | "currency" | "reminders" | "open-to" | "appearance" | "delete";
type Tone = "groceries" | "transport" | "eating" | "utilities" | "income" | "invest" | "rent" | "other" | "out" | "danger";

/** The currencies listed before any search; any other is a search away. */
const CURRENCIES = ["GHS", "USD", "EUR", "GBP", "NGN", "KES", "ZAR", "CAD"];

export const STRENGTHS: { value: ReminderStrength; label: string; detail: string }[] = [
  { value: "gentle", label: "Gentle", detail: "Once" },
  { value: "persistent", label: "Persistent", detail: "Every 15 min" },
  { value: "wont_let_go", label: "Won’t let go", detail: "Full screen" },
];

const APPEARANCES: { value: AppearanceChoice; label: string }[] = [{ value: "system", label: "Match my phone" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }];

const HOMES: { value: HomeScreen; label: string }[] = [{ value: "overview", label: "Home" }, { value: "chat", label: "Alfred" }];

export function initials(name: string, email: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? email).slice(0, 2);
  return letters.toUpperCase();
}

export function SettingsScreen({ initial, email: initialEmail, hasPassword: initialHasPassword, strength: initialStrength, budgetAlerts: initialBudgetAlerts = true, home: initialHome, start }: {
  initial: AccountSettings;
  email: string;
  hasPassword: boolean;
  strength: ReminderStrength;
  budgetAlerts?: boolean;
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
  const [alertsError, setAlertsError] = useState("");
  const [screen, setScreen] = useState<Screen | null>(start ?? null);
  const [appearance, setAppearance] = useAppearanceChoice();
  const device = useDeviceNotifications();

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

  /** Saves straight away and goes back if the save fails. */
  const switchBudgetAlerts = async () => {
    const next = !budgetAlerts;
    setBudgetAlerts(next);
    setAlertsError("");
    const response = await fetch("/api/settings/reminders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ budgetAlerts: next }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    if (!response?.ok || !reply?.ok) {
      setBudgetAlerts(!next);
      setAlertsError(reply?.text ?? "Couldn’t save");
    }
  };

  const close = () => setScreen(null);
  const name = settings.preferredName.trim();
  const strengthLabel = STRENGTHS.find((item) => item.value === strength)?.label ?? "Gentle";

  return (
    <div className="alfred-prefs">
      <section className="group me" aria-label="Your profile">
        <h2>Your profile</h2>
        <button type="button" className="profile" onClick={() => setScreen("profile")}>
          <span className="avatar" aria-hidden="true">{initials(name, email)}</span>
          <span className="who">
            <b>{name || "Your profile"}</b>
            <small>{email}</small>
          </span>
          <span className="go"><Icon name="caret-right" /></span>
          <span className="edit">Edit my details</span>
        </button>
      </section>

      <Group title="Your money">
        <Row icon="coins" tone="utilities" label="Currency" value={settings.currency} onClick={() => setScreen("currency")} />
      </Group>

      <Group title="Alfred">
        <Row own="bell-ringing" tone="eating" label="Reminders" value={strengthLabel} onClick={() => setScreen("reminders")} />
        <li className="row">
          <Tile tone="rent"><Icon name="chart-pie-slice" /></Tile>
          <span className="label" id="budget-alerts-label">Budget alerts</span>
          <button type="button" role="switch" aria-labelledby="budget-alerts-label" aria-checked={budgetAlerts} className="switch-button" onClick={() => void switchBudgetAlerts()}><span className="switch" aria-hidden="true" /></button>
        </li>
        <li className="row">
          <Tile tone="other"><SettingsIcon name="bell-ringing" /></Tile>
          <span className="label" id="device-notifications-label">Notifications</span>
          <button type="button" role="switch" aria-labelledby="device-notifications-label" aria-checked={device.on} aria-busy={device.busy} className="switch-button" onClick={() => void device.toggle()}><span className="switch" aria-hidden="true" /></button>
        </li>
        <Row icon="device-mobile" tone="transport" label="Telegram" href="/settings/telegram" />
      </Group>
      <Problem text={alertsError || device.error} />

      <Group title="App">
        <Row icon="house" tone="invest" label="Open to" value={HOMES.find((item) => item.value === home)?.label} onClick={() => setScreen("open-to")} />
        <Row own="moon" tone="invest" label="Appearance" value={APPEARANCES.find((item) => item.value === appearance)?.label} onClick={() => setScreen("appearance")} />
      </Group>

      <Group title="Your data">
        <Row own="download" tone="income" label="Download my data" href="/api/export" download />
        <li>
          <form action="/api/sign-out" method="post">
            <button type="submit" className="row out">
              <Tile tone="out"><SettingsIcon name="sign-out" /></Tile>
              <span className="label">Log out</span>
            </button>
          </form>
        </li>
        <li>
          <button type="button" className="row danger" onClick={() => setScreen("delete")}>
            <Tile tone="danger"><SettingsIcon name="trash" /></Tile>
            <span className="label">Delete my data</span>
          </button>
        </li>
      </Group>
      {screen === "delete" ? <DeleteDataPage onBack={close} /> : null}

      {screen === "profile" ? (
        <ProfilePage name={name} email={email} hasPassword={hasPassword} onBack={close} onSave={(preferredName) => save({ preferredName })} onEmail={() => setScreen("email")} onPassword={() => setScreen("password")} />
      ) : null}
      {screen === "email" ? <EmailPage current={email} onBack={() => setScreen("profile")} onChanged={(next) => { setEmail(next); setScreen("profile"); }} /> : null}
      {screen === "password" ? <PasswordPage adding={!hasPassword} onBack={() => setScreen("profile")} onSaved={() => { setHasPassword(true); setScreen("profile"); }} /> : null}
      {screen === "currency" ? (
        <CurrencyPage value={settings.currency} onBack={close} onPick={(currency) => save({ currency })} />
      ) : null}
      {screen === "reminders" ? <RemindersPage settings={settings} strength={strength} onBack={close} onStrength={setStrength} onSave={save} /> : null}
      {screen === "open-to" ? (
        <ChoicePage
          title="Open to"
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

function Tile({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`tile-lg ${tone}`} aria-hidden="true">{children}</span>;
}

function Row({ icon, own, tone, label, value, onClick, href, download }: {
  icon?: IconName;
  own?: SettingsIconName;
  tone: Tone;
  label: string;
  value?: string;
  onClick?: () => void;
  href?: string;
  download?: boolean;
}) {
  const inner = (
    <>
      <Tile tone={tone}>{own ? <SettingsIcon name={own} /> : icon ? <Icon name={icon} /> : null}</Tile>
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

/** "Delete my data": asks once, then clears everything they logged and starts them fresh ("Web / Settings · Delete my data · Confirm"). */
function DeleteDataPage({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/data", { method: "DELETE" });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; text?: string } | null;
      if (!response.ok || !body?.ok) throw new Error(body?.text || "Your data could not be deleted. Nothing was changed, so try again.");
      // Fresh pages everywhere, so nothing deleted is still shown from before.
      router.push("/dashboard");
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Your data could not be deleted. Nothing was changed, so try again.");
      setBusy(false);
    }
  };
  return (
    <Page label="Delete all your data?" className="delete-data" onClose={busy ? undefined : onBack}>
      <span className="tile-lg danger" aria-hidden="true"><SettingsIcon name="trash" /></span>
      <h2>Delete all your data?</h2>
      <p>Every payment, budget, investment and chat with Alfred goes for good, and you start fresh. Your account and settings stay.</p>
      <Problem text={error} />
      <div className="choices">
        <button type="button" className="btn keep" onClick={onBack} disabled={busy}>Cancel</button>
        <button type="button" className="btn go" onClick={() => void remove()} disabled={busy}>{busy ? "Deleting…" : "Delete everything"}</button>
      </div>
    </Page>
  );
}

function Problem({ text }: { text: string }) {
  return text ? <p className="problem" role="alert">{text}</p> : null;
}

function ProfilePage({ name: savedName, email, hasPassword, onBack, onSave, onEmail, onPassword }: {
  name: string;
  email: string;
  hasPassword: boolean;
  onBack: () => void;
  onSave: (name: string) => Promise<string>;
  onEmail: () => void;
  onPassword: () => void;
}) {
  const [name, setName] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = name.trim() !== savedName && name.trim().length > 0;
  return (
    <Page label="Your profile">
      <Top title="Your profile" onBack={onBack} />
      <div className="photo"><span className="avatar big" aria-hidden="true">{initials(name, email)}</span></div>
      <label className="field-block">
        <span>Your name</span>
        <input value={name} maxLength={80} autoComplete="name" onChange={(event) => setName(event.target.value)} />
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
        <button type="button" className="btn cancel" onClick={onBack}>Cancel</button>
        <button
          type="button"
          className="btn"
          disabled={!changed || busy}
          onClick={async () => {
            setBusy(true);
            const problem = await onSave(name.trim());
            setBusy(false);
            setError(problem);
            if (!problem) onBack();
          }}
        >
          {busy ? "Saving…" : <span>Save<span className="web-only"> changes</span></span>}
        </button>
      </div>
    </Page>
  );
}

function EmailPage({ current, onBack, onChanged }: { current: string; onBack: () => void; onChanged: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clean = email.trim().toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) && clean !== current.toLowerCase();

  const send = async () => {
    setBusy(true);
    setError("");
    const response = await fetch("/api/account/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: clean }) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && reply?.ok) {
      setSentTo(clean);
      setCode("");
    } else setError(reply?.text ?? "Couldn’t send a code");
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
    <Page label="Change email">
      <Top title="Change email" onBack={onBack} />
      <label className="field-block">
        <span>New email</span>
        <input type="email" inputMode="email" autoComplete="email" autoFocus value={email} maxLength={320} onChange={(event) => setEmail(event.target.value)} />
      </label>
      {waiting ? (
        <div className="field-block">
          <span id="code-label">Code from your new email</span>
          <CodeBoxes value={code} onChange={setCode} labelledBy="code-label" />
          <button type="button" className="link" disabled={busy} onClick={() => void send()}>Send a new code</button>
        </div>
      ) : null}
      <div className="grow" />
      <Problem text={error} />
      {waiting
        ? <button type="button" className="btn" disabled={busy || code.length !== 6} onClick={() => void confirm()}>{busy ? "Changing…" : "Change email"}</button>
        : <button type="button" className="btn" disabled={busy || !valid} onClick={() => void send()}>{busy ? "Sending…" : "Send code"}</button>}
    </Page>
  );
}

/** Six boxes over one input, so typing, pasting and the phone's code suggestion all just work. */
export function CodeBoxes({ value, onChange, labelledBy }: { value: string; onChange: (value: string) => void; labelledBy: string }) {
  return (
    <div className="code">
      <input
        aria-labelledby={labelledBy}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        maxLength={6}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
      />
      {Array.from({ length: 6 }, (_, index) => <span key={index} className={index === Math.min(value.length, 5) ? "next" : undefined} aria-hidden="true">{value[index] ?? ""}</span>)}
    </div>
  );
}

function PasswordPage({ adding, onBack, onSaved }: { adding: boolean; onBack: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [shown, setShown] = useState({ first: false, second: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = adding ? "Add a password" : "Change password";

  const submit = async () => {
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters");
    if (password !== again) return setError("Those don’t match");
    setBusy(true);
    try {
      const { error: problem } = await createSupabaseBrowserClient().auth.updateUser({ password, data: { has_password: true } });
      if (problem) setError(/same|different/i.test(problem.message) ? "That’s your current password" : /weak|short|characters/i.test(problem.message) ? "Choose a stronger password" : "Couldn’t save");
      else onSaved();
    } catch {
      setError("Couldn’t save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page label={title}>
      <Top title={title} onBack={onBack} />
      <Secret label="New password" value={password} shown={shown.first} onChange={setPassword} onShow={() => setShown({ ...shown, first: !shown.first })} autoFocus />
      <Secret label="Type it again" value={again} shown={shown.second} onChange={setAgain} onShow={() => setShown({ ...shown, second: !shown.second })} />
      <div className="grow" />
      <Problem text={error} />
      <button type="button" className="btn" disabled={busy || !password || !again} onClick={() => void submit()}>{busy ? "Saving…" : "Save password"}</button>
    </Page>
  );
}

function Secret({ label, value, shown, onChange, onShow, autoFocus }: { label: string; value: string; shown: boolean; onChange: (value: string) => void; onShow: () => void; autoFocus?: boolean }) {
  return (
    <div className="field-block">
      <span>{label}</span>
      <span className="secret">
        <input aria-label={label} type={shown ? "text" : "password"} autoComplete="new-password" autoFocus={autoFocus} value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={shown} onClick={onShow}><SettingsIcon name="eye" /></button>
      </span>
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
    <Page label="Currency">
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
    <Page label={title}>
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

function Radios<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { value: T; label: string; detail?: string; lead?: string }[]; onPick: (value: T) => void }) {
  return (
    <ul className="card" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <li key={option.value}>
          <button type="button" className="row slim" role="radio" aria-checked={option.value === value} onClick={() => onPick(option.value)}>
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
  { key: "morning", label: "Morning", enabled: "morningEnabled", time: "morningTime", icon: "sun-horizon", tone: "utilities" },
  { key: "afternoon", label: "Afternoon", enabled: "commuteEnabled", time: "commuteTime", icon: "sun", tone: "groceries" },
  { key: "evening", label: "Evening", enabled: "eveningEnabled", time: "eveningTime", icon: "moon-stars", tone: "rent" },
] as const;

/** "19:00" as "7:00 PM". */
function clock(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function RemindersPage({ settings, strength, onBack, onStrength, onSave }: {
  settings: AccountSettings;
  strength: ReminderStrength;
  onBack: () => void;
  onStrength: (value: ReminderStrength) => void;
  onSave: (change: Partial<AccountSettings>) => Promise<string>;
}) {
  const [times, setTimes] = useState(() => Object.fromEntries(CHECK_INS.flatMap((item) => [[item.enabled, settings[item.enabled]], [item.time, settings[item.time]]])) as Pick<AccountSettings, (typeof CHECK_INS)[number]["enabled"] | (typeof CHECK_INS)[number]["time"]>);
  const [error, setError] = useState("");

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
    <Page label="Reminders">
      <Top title="Reminders" onBack={onBack} />
      <section className="group" aria-label="How hard Alfred pushes">
        <h2>How hard Alfred pushes</h2>
        <Radios label="How hard Alfred pushes" value={strength} options={STRENGTHS} onPick={(next) => void pickStrength(next)} />
      </section>
      <section className="group" aria-label="Check-ins">
        <h2>Check-ins</h2>
        <ul className="card">
          {CHECK_INS.map((item) => (
            <li key={item.key} className="row check-in">
              <Tile tone={item.tone}><Icon name={item.icon} /></Tile>
              <span className="when">
                <span className="label" id={`${item.key}-label`}>{item.label}</span>
                <label className="time">
                  <span>{clock(times[item.time])}</span>
                  <input type="time" aria-label={`${item.label} time`} value={times[item.time]} onChange={(event) => { if (event.target.value) void change({ ...times, [item.time]: event.target.value }); }} />
                </label>
              </span>
              <button type="button" role="switch" aria-labelledby={`${item.key}-label`} aria-checked={times[item.enabled]} className="switch-button" onClick={() => void change({ ...times, [item.enabled]: !times[item.enabled] })}><span className="switch" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      </section>
      <Problem text={error} />
    </Page>
  );
}
