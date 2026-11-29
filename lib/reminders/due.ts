export type ReminderKind = "morning" | "commute" | "evening";

export function reminderText(kind: ReminderKind, preferredName: string): string {
  const name = preferredName.trim();
  if (kind === "morning") return `Morning${name ? `, ${name}` : ""}! Anything to log from last night?`;
  // The commute slot is the afternoon check-in in the redesigned onboarding.
  if (kind === "commute") return `Good afternoon${name ? `, ${name}` : ""}! Spent anything since this morning?`;
  return `${name ? `${name}, evening` : "Evening"} check-in. How did today go?`;
}
