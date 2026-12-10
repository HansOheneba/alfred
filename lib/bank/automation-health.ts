export type AutomationHealth = "not_set_up" | "old_key" | "not_linked" | "no_text" | "waiting" | "working";

export const TRIGGER_WORD = "GHS";

export type HealthSignals = {
  hasKey: boolean;
  lastUsedAt: string | null;
  lastEmptyAt: string | null;
  lastRejectedAt: string | null;
  lastTextAt: string | null;
};

const time = (at: string | null) => (at ? Date.parse(at) : Number.NEGATIVE_INFINITY);

export function automationHealth(signals: HealthSignals): AutomationHealth {
  if (!signals.hasKey) return "not_set_up";
  const used = time(signals.lastUsedAt);
  if (time(signals.lastRejectedAt) > used) return "old_key";
  if (!signals.lastUsedAt) return "not_linked";
  if (time(signals.lastEmptyAt) > time(signals.lastTextAt)) return "no_text";
  return signals.lastTextAt ? "working" : "waiting";
}

export const HEALTH_FIX: Partial<Record<AutomationHealth, { title: string; fix: string }>> = {
  old_key: {
    title: "Your phone used an old key",
    fix: "Set it up again: copy your key, add the shortcut, and paste the key when Shortcuts asks. If Shortcuts offers Keep Both, choose Replace.",
  },
  no_text: {
    title: "Your automation ran, but sent no text",
    fix: "In Shortcuts, open the automation and tap Send to Alfred. Set its input to Shortcut Input (the Message), then make sure it runs without asking (Run Immediately, or Confirm Before Run off).",
  },
};

export const after = (at: string | null, since: number) => time(at) >= since;
