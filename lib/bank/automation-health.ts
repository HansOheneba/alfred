/**
 * How far the iPhone automation has got, from what Alfred has heard from the phone, so setup and Settings can
 * say what's wrong and how to fix it instead of "Linked" while nothing arrives.
 *
 * - `old_key`: the phone tried with a key Alfred doesn't know (an old shortcut, or Keep Both), after it last got through.
 * - `not_linked`: the shortcut has never reached Alfred with this key.
 * - `no_text`: the automation ran but iOS gave the shortcut nothing, after the last real text.
 * - `waiting`: linked, but no text has come through the automation yet.
 * - `working`: a real text came through the automation, and nothing has gone wrong since.
 */
export type AutomationHealth = "not_set_up" | "old_key" | "not_linked" | "no_text" | "waiting" | "working";

/** The trigger word: every payment text Ghana's banks and mobile money send contains it ("Balance" misses some). */
export const TRIGGER_WORD = "GHS";

export type HealthSignals = {
  /** Whether there is a key at all. */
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

/** What each problem means and the fix, in the words setup and Settings show. Only problems have one. */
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

/** Whether a time is newer than another, for "has anything changed since setup started". */
export const after = (at: string | null, since: number) => time(at) >= since;
