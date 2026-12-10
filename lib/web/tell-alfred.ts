export type TellAlfredFrom = "home" | "activity" | "budgets";

export const tellAlfred = (from: TellAlfredFrom) => `/chat?focus=1&from=${from}`;
export const TELL_ALFRED = tellAlfred("home");
export const ADD_FROM_ACTIVITY = tellAlfred("activity");

export function backFrom(from: string | undefined): { href: string; label: string } | null {
  if (from === "activity") return { href: "/activity", label: "Back to Activity" };
  if (from === "budgets") return { href: "/budgets", label: "Back to Budgets" };
  if (from === "home") return { href: "/dashboard", label: "Back to Dashboard" };
  return null;
}
