/**
 * Telegram in Settings shows only when this is "on". Alfred starts chat-only,
 * so it stays hidden by default; linked accounts keep working either way.
 */
export function telegramSettingsOn(value = process.env.NEXT_PUBLIC_ALFRED_TELEGRAM): boolean {
  return value?.trim().toLowerCase() === "on";
}
