/**
 * What's new: a post from the team listing what changed in Alfred, each update with an icon,
 * a heading and one line. Safe for the browser: no database here.
 */

/** The icons the team picks from, in the picker's order; new updates start with the sparkle. */
export const UPDATE_ICONS = ["sparkle", "chat", "budgets", "bell", "bolt", "wallet", "coins", "piggy-bank", "chart-up", "lock", "phone", "sliders"] as const;
export type UpdateIcon = (typeof UPDATE_ICONS)[number];
export const UPDATE_ICON_LABEL: Record<UpdateIcon, string> = {
  sparkle: "Sparkle", chat: "Chat", budgets: "Budgets", bell: "Bell", bolt: "Bolt", wallet: "Wallet",
  coins: "Coins", "piggy-bank": "Piggy bank", "chart-up": "Chart", lock: "Lock", phone: "Phone", sliders: "Sliders",
};

export type Update = { icon: UpdateIcon; heading: string; line: string };

export const WHATS_NEW_TITLE = "What’s new in Alfred";
export const HEADING_MAX = 60;
export const LINE_MAX = 140;
export const UPDATES_MAX = 8;

const isIcon = (value: unknown): value is UpdateIcon => typeof value === "string" && (UPDATE_ICONS as readonly string[]).includes(value);

/** Reads updates stored as JSON; anything malformed is dropped rather than shown. */
export function readUpdates(value: unknown): Update[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { icon, heading, line } = item as Record<string, unknown>;
    return isIcon(icon) && typeof heading === "string" && typeof line === "string" && heading ? [{ icon, heading, line }] : [];
  });
}

/** The post as plain text: the chat message's text, the email's text part and what Alfred reads. */
export const updatesText = (updates: readonly Update[]) => updates.map((update) => (update.line ? `${update.heading}: ${update.line}` : update.heading)).join("\n");

/** The notification: just the headings, short enough for the lock screen. */
export function updatesHeadline(updates: readonly Update[]): string {
  const all = updates.map((update) => update.heading.trim()).join(" · ");
  return all.length <= 180 ? all : `${all.slice(0, 179).trimEnd()}…`;
}
