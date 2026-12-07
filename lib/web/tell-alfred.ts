/** The tabs with a "Tell Alfred" button. Chat remembers which one it came from, to offer the way back after a save. */
export type TellAlfredFrom = "home" | "activity" | "budgets";

/** Where every "Tell Alfred" button goes: chat, ready to type in, with "Fill it in myself" under the message box. */
export const tellAlfred = (from: TellAlfredFrom) => `/chat?focus=1&from=${from}`;
export const TELL_ALFRED = tellAlfred("home");
export const ADD_FROM_ACTIVITY = tellAlfred("activity");

/** The tab a "Tell Alfred" button was on, and what to call the way back to it. Anything else has no way back. */
export function backFrom(from: string | undefined): { href: string; label: string } | null {
  if (from === "activity") return { href: "/activity", label: "Back to Activity" };
  if (from === "budgets") return { href: "/budgets", label: "Back to Budgets" };
  if (from === "home") return { href: "/dashboard", label: "Back to Dashboard" };
  return null;
}
