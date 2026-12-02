"use client";

import { useEffect, useState, type ReactNode } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import { SettingsSectionSkeleton } from "@/app/components/page-skeletons";
import { Button, Card, Field, inputClass } from "@/app/components/ui";
import { TemporalInput } from "@/app/components/temporal-input";
import { Select } from "@/app/components/select";
import { MutationUnconfirmedError, requestMutationJson, requireMutationRecovery } from "@/app/components/mutation-request";
import { BudgetsSection, GoalsSection } from "@/app/settings/money-sections";
import { AppSection } from "@/app/settings/app-section";
import { BankSection } from "@/app/settings/bank-section";
import { AutomationsSection } from "@/app/settings/automations-section";
import { resolveSettingsSection, settingsNavigationStatuses, SETTINGS_SECTIONS, SETTINGS_SECTION_DESCRIPTIONS, SettingsNavigation, type SettingsSectionId } from "@/app/settings/settings-navigation";
import { DataSection } from "@/app/settings/data-section";
import { AccountRulesSection } from "@/app/settings/account-rules-section";
import type { AccountSettings } from "@/lib/accounts/settings-store";
import type { HomeScreen } from "@/lib/web/home";
import type { Ledger } from "@/lib/web/ledger";
import type { SettingsBudgets, SettingsGoals, SettingsBank } from "@/lib/web/secondary-read-models";
import { useOwnedSettingsData } from "@/app/settings/lazy-settings-data";
import { fitTime, timeBounds, type SlotKey } from "@/lib/reminders/slot-range";

const TIMEZONES = [
  "Africa/Accra",
  "Africa/Lagos",
  "Africa/Johannesburg",
  "Africa/Nairobi",
  "Africa/Cairo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "America/Toronto",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "UTC",
];

const CURRENCIES = ["GHS", "USD", "EUR", "GBP", "NGN", "KES", "ZAR", "CAD"];

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; text: string };

function savedSettings(value: unknown): value is AccountSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Record<string, unknown>;
  if (!["preferredName", "currency", "timezone", "financialGoals", "telegramUserId"].every(key => typeof settings[key] === "string")
    || !["telegramLocked", "morningEnabled", "commuteEnabled", "eveningEnabled"].every(key => typeof settings[key] === "boolean")
    || !["morningTime", "commuteTime", "eveningTime"].every(key => typeof settings[key] === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(settings[key] as string))
    || !["concise", "detailed"].includes(settings.communicationPreference as string)
    || !/^[A-Z]{3}$/.test(settings.currency as string)) return false;
  try { new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone as string }).format(0); return true; } catch { return false; }
}

export function SettingsView({
  initial,
  ledger,
  botUsername,
  home,
  ownerId,
  refreshKey = "provided",
  only,
}: {
  /** Shows just this one section, with no list of the others. */
  only?: SettingsSectionId;
  initial: AccountSettings;
  ledger?: Ledger;
  botUsername?: string | null;
  home: HomeScreen;
  ownerId?: string;
  refreshKey?: string;
}) {
  const [section, setSection] = useState<SettingsSectionId>(only ?? "profile");
  const [mobileSectionOpen, setMobileSectionOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const budgets = useOwnedSettingsData<SettingsBudgets>("/api/settings/ledger?section=budgets", "budgets", section === "budgets", ledger, ownerId, refreshKey);
  const goals = useOwnedSettingsData<SettingsGoals>("/api/settings/ledger?section=goals", "goals", section === "goals", ledger, ownerId, refreshKey);
  const bank = useOwnedSettingsData<SettingsBank>("/api/settings/ledger?section=bank", "bank", section === "bank", ledger ? { currency: ledger.currency, bank: ledger.bank } : undefined, ownerId, refreshKey);
  const telegram = useOwnedSettingsData<string | null>("/api/settings/telegram", "botUsername", section === "telegram", botUsername, ownerId, refreshKey);

  // Deep links such as /settings#budgets open the matching section.
  useEffect(() => {
    if (only) return;
    const fromHash = () => {
      const next = resolveSettingsSection(window.location.hash);
      if (next) setSection(next);
      setMobileSectionOpen(next !== null);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("popstate", fromHash);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("popstate", fromHash);
    };
  }, [only]);

  function choose(id: SettingsSectionId) {
    setSection(id);
    setMobileSectionOpen(true);
    if (window.location.hash !== `#${id}`) window.history.pushState(window.history.state, "", `#${id}`);
    if (window.matchMedia?.("(max-width: 767px)").matches) requestAnimationFrame(() => document.querySelector<HTMLElement>(".alfred-settings-mobileBack")?.focus({ preventScroll: true }));
  }

  function showSections() {
    setMobileSectionOpen(false);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
    if (window.matchMedia?.("(max-width: 767px)").matches) requestAnimationFrame(() => document.querySelector<HTMLElement>(`.alfred-settings-navigation [data-section="${section}"]`)?.focus({ preventScroll: true }));
  }

  function update<K extends keyof AccountSettings>(key: K, value: AccountSettings[K]) {
    setSave({ kind: "idle" });
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit() {
    setSave({ kind: "saving" });
    try {
      const payload = await requestMutationJson<{ ok?: unknown; text?: unknown; settings?: unknown } | null>("/api/settings", "POST", form);
      if (payload?.ok === false) {
        setSave({ kind: "error", text: typeof payload.text === "string" ? payload.text : "Those settings could not be saved." });
        return;
      }
      if (payload?.ok !== true || !savedSettings(payload.settings)) {
        requireMutationRecovery();
        throw new MutationUnconfirmedError();
      }
      const next = payload.settings;
      setForm(next);
      setSaved(next);
      budgets.retry(); goals.retry(); bank.retry();
      setSave({ kind: "saved" });
    } catch (error) {
      setSave({ kind: "error", text: error instanceof Error ? error.message : "The settings result could not be confirmed. Reload before trying again." });
    }
  }

  const saveBar = <SaveBar dirty={dirty} state={save} onSave={() => void submit()} onReset={() => setForm(saved)} />;

  return (
    <div className="alfred-settings mx-auto w-full max-w-5xl px-4 py-6 pb-20 sm:py-8" data-mobile-section-open={only ? true : mobileSectionOpen} data-only={only}>
      {only ? null : (
        <header className="alfred-settings-heading mb-6">
          <h1 className="font-display text-2xl font-medium leading-tight tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted">Everything else Alfred keeps track of.</p>
        </header>
      )}

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        {only ? null : <SettingsNavigation section={section} onChoose={choose} statuses={settingsNavigationStatuses(saved, bank.value?.bank)} />}

        <div id="alfred-settings-detail" role="region" aria-label={SETTINGS_SECTIONS.find(item => item.id === section)?.label ?? "Settings"} className="alfred-settings-detail min-w-0 flex-1">
          {only ? null : <Button variant="ghost" className="alfred-settings-mobileBack" onClick={showSections}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>Back to settings</Button>}
          {only ? null : <p className="alfred-settings-context">{SETTINGS_SECTION_DESCRIPTIONS[section]}</p>}
          {section === "profile" ? (
            <Card title="Profile">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Preferred name" hint="What Alfred calls you.">
                  <input
                    value={form.preferredName}
                    maxLength={80}
                    autoComplete="nickname"
                    onChange={(event) => update("preferredName", event.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Currency" hint="Your main currency for totals and charts.">
                  <Select value={form.currency} onChange={(event) => update("currency", event.target.value)} className={inputClass}>
                    {[...new Set([form.currency, ...CURRENCIES])].map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Timezone" hint="Decides what counts as today and when reminders arrive.">
                  <Select value={form.timezone} onChange={(event) => update("timezone", event.target.value)} className={inputClass}>
                    {[...new Set([form.timezone, ...TIMEZONES])].map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replace(/_/g, " ")}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Financial goals" hint="Anything you're working towards. Alfred keeps it in mind.">
                    <textarea
                      value={form.financialGoals}
                      maxLength={2000}
                      rows={4}
                      onChange={(event) => update("financialGoals", event.target.value)}
                      className={`${inputClass} h-auto py-2 leading-6`}
                      placeholder="Save for a laptop by March, spend less on rides…"
                    />
                  </Field>
                </div>
              </div>
              {saveBar}
            </Card>
          ) : null}

          {section === "replies" ? (
            <Card title="Alfred's replies">
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="sr-only">Reply length</legend>
                <Choice
                  checked={form.communicationPreference === "concise"}
                  onChange={() => update("communicationPreference", "concise")}
                  title="Concise"
                  body="Short answers: the number and a line of context."
                />
                <Choice
                  checked={form.communicationPreference === "detailed"}
                  onChange={() => update("communicationPreference", "detailed")}
                  title="A bit more detail"
                  body="Breakdowns and a little more explanation when it helps."
                />
              </fieldset>
              {saveBar}
            </Card>
          ) : null}

          {((budgets.refreshing && section === "budgets") || (goals.refreshing && section === "goals") || (bank.refreshing && section === "bank") || (telegram.refreshing && section === "telegram")) ? <p role="status" className="flex items-center gap-2 text-sm text-muted"><Spinner />Updating…</p> : null}
          {section === "budgets" ? budgets.value ? <BudgetsSection ledger={budgets.value} /> : <DeferredSection title="Budgets" error={budgets.error} onRetry={budgets.retry} /> : null}
          {section === "goals" ? goals.value ? <GoalsSection ledger={goals.value} /> : <DeferredSection title="Savings goals" error={goals.error} onRetry={goals.retry} /> : null}

          {section === "reminders" ? (
            <Card title="Reminders">
              <p className="mb-4 text-sm text-muted">Alfred sends these on Telegram, in your timezone ({form.timezone.replace(/_/g, " ")}).</p>
              <div className="flex flex-col divide-y divide-line">
                <Reminder
                  label="Morning check-in"
                  description="A nudge to plan the day's spending."
                  enabled={form.morningEnabled}
                  time={form.morningTime}
                  onEnabled={(value) => update("morningEnabled", value)}
                  onTime={(value) => update("morningTime", fitTime("morning", value))}
                  slot="morning"
                />
                <Reminder
                  label="Commute"
                  description="A reminder to log transport."
                  enabled={form.commuteEnabled}
                  time={form.commuteTime}
                  onEnabled={(value) => update("commuteEnabled", value)}
                  onTime={(value) => update("commuteTime", fitTime("commute", value))}
                  slot="commute"
                />
                <Reminder
                  label="Evening review"
                  description="Catch anything you didn't log today."
                  enabled={form.eveningEnabled}
                  time={form.eveningTime}
                  onEnabled={(value) => update("eveningEnabled", value)}
                  onTime={(value) => update("eveningTime", fitTime("evening", value))}
                  slot="evening"
                />
              </div>
              {saveBar}
            </Card>
          ) : null}

          {section === "telegram" ? (
            telegram.value !== undefined ? <TelegramSection form={form} saved={saved} botUsername={telegram.value} update={update} saveBar={saveBar} /> : <DeferredSection title="Telegram" error={telegram.error} onRetry={telegram.retry} />
          ) : null}

          {section === "bank" ? bank.value ? <BankSection bank={bank.value.bank} currency={bank.value.currency} /> : <DeferredSection title="Bank messages" error={bank.error} onRetry={bank.retry} /> : null}
          {section === "automations" ? <AutomationsSection key={ownerId ?? "session"} ownerId={ownerId} /> : null}
          {section === "rules" ? <AccountRulesSection key={ownerId} ownerId={ownerId} /> : null}
          {section === "app" ? <AppSection home={home} /> : null}
          {section === "data" ? <DataSection /> : null}
        </div>
      </div>
    </div>
  );
}

function DeferredSection({ title, error, onRetry }: { title: string; error?: string; onRetry: () => void }) {
  if (!error) return <SettingsSectionSkeleton title={title} />;
  return <Card title={title}>
    <p role="alert" className="text-sm text-danger">{error}</p>
    <Button className="mt-4" onClick={onRetry}>Try again</Button>
  </Card>;
}

function SaveBar({ dirty, state, onSave, onReset }: { dirty: boolean; state: SaveState; onSave: () => void; onReset: () => void }) {
  return (
    <div className="alfred-buttonGroup--mobileStack mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
      <p className="mr-auto text-sm" role="status" aria-live="polite">
        {state.kind === "error" ? (
          <span className="text-danger">{state.text}</span>
        ) : state.kind === "saved" && !dirty ? (
          <span className="text-success">Saved ✓</span>
        ) : dirty ? (
          <span className="text-muted">Unsaved changes</span>
        ) : null}
      </p>
      {dirty ? (
        <Button variant="ghost" className="alfred-button--mobileFull" onClick={onReset} disabled={state.kind === "saving"}>
          Discard
        </Button>
      ) : null}
      <Button variant="primary" className="alfred-button--mobileFull" onClick={onSave} disabled={!dirty || state.kind === "saving"} aria-busy={state.kind === "saving"} aria-label="Save changes">
        {state.kind === "saving" ? <Spinner /> : "Save changes"}
      </Button>
    </div>
  );
}

function Choice({ checked, onChange, title, body }: { checked: boolean; onChange: () => void; title: string; body: string }) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-accent ${
        checked ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong"
      }`}
    >
      <input type="radio" name="reply-length" checked={checked} onChange={onChange} className="mt-1 accent-[var(--accent)]" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-1 block text-sm text-muted">{body}</span>
      </span>
    </label>
  );
}

function Reminder({
  label,
  description,
  enabled,
  time,
  slot,
  onEnabled,
  onTime,
}: {
  label: string;
  description: string;
  enabled: boolean;
  time: string;
  slot: SlotKey;
  onEnabled: (value: boolean) => void;
  onTime: (value: string) => void;
}) {
  const id = label.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={`${id}-label`}
          onClick={() => onEnabled(!enabled)}
          className="grid size-11 shrink-0 place-items-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          <span aria-hidden="true" className={`relative h-6 w-11 rounded-full transition ${enabled ? "bg-accent" : "bg-surface-2 ring-1 ring-line-strong"}`}>
            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${enabled ? "left-[22px]" : "left-0.5"}`} />
          </span>
        </button>
        <div>
          <p id={`${id}-label`} className="text-sm font-medium">
            {label}
          </p>
          <p className="text-xs text-muted">{description}</p>
        </div>
      </div>
      <label className="sr-only" htmlFor={`${id}-time`}>
        {label} time
      </label>
      <TemporalInput
        id={`${id}-time`}
        type="time"
        value={time}
        disabled={!enabled}
        {...timeBounds(slot)}
        onChange={(event) => onTime(event.target.value)}
        style={{ width: "8rem", flexShrink: 0 }}
      />
    </div>
  );
}

function TelegramSection({
  form,
  saved,
  botUsername,
  update,
  saveBar,
}: {
  form: AccountSettings;
  saved: AccountSettings;
  botUsername: string | null;
  update: <K extends keyof AccountSettings>(key: K, value: AccountSettings[K]) => void;
  saveBar: ReactNode;
}) {
  const status = saved.telegramLocked ? "linked" : saved.telegramUserId ? "waiting" : "none";
  const badge = {
    linked: { text: "Connected", className: "bg-success/15 text-success" },
    waiting: { text: "Waiting for your first message", className: "bg-accent-soft text-accent" },
    none: { text: "Not connected", className: "bg-surface-2 text-muted" },
  }[status];
  const botLink = botUsername ? `https://t.me/${botUsername}` : null;

  return (
    <Card title="Telegram">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-bg p-4">
        <div>
          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${badge.className}`}>{badge.text}</span>
          <p className="mt-2 text-sm text-muted">
            {status === "linked"
              ? `Alfred is chatting with Telegram ID ${saved.telegramUserId}. Your chat history and records are shared with the website.`
              : status === "waiting"
                ? `ID ${saved.telegramUserId} is saved. Send Alfred any message on Telegram to finish connecting.`
                : "Connect Telegram to log spending on the go and get reminders."}
          </p>
          {botUsername ? <p className="mt-1 text-xs text-faint">@{botUsername}</p> : null}
        </div>
        {botLink ? (
          <a
            href={botLink}
            target="_blank"
            rel="noreferrer"
            className={buttonClassName({ variant: "primary", className: "alfred-button--mobileFull" })}
          >
            Open Alfred on Telegram
          </a>
        ) : null}
      </div>

      {status !== "linked" ? (
        <ol className="mt-5 flex flex-col gap-3 text-sm">
          {[
            botLink ? "Open Alfred on Telegram with the button above." : "Open Alfred's bot on Telegram.",
            "Send /id. Alfred replies with your Telegram user ID.",
            "Paste that number below and save.",
            "Send Alfred any message. That connects and locks the ID to your account.",
          ].map((step, index) => (
            <li key={step} className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-medium text-accent">{index + 1}</span>
              <span className="pt-0.5 text-muted">{step}</span>
            </li>
          ))}
        </ol>
      ) : null}

      <div className="mt-5 max-w-sm">
        <Field
          label="Telegram user ID"
          hint={
            form.telegramLocked
              ? "Locked because Alfred already received a message from this account."
              : "You can change this until the first message arrives from that Telegram account."
          }
        >
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={form.telegramUserId}
            disabled={form.telegramLocked}
            onChange={(event) => update("telegramUserId", event.target.value.replace(/\D/g, ""))}
            className={`${inputClass} disabled:opacity-60`}
            placeholder="e.g. 123456789"
          />
        </Field>
      </div>
      {form.telegramLocked ? null : saveBar}
    </Card>
  );
}
