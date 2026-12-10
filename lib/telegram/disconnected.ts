/**
 * Alfred no longer talks to Telegram: the bot now belongs to Tony. Every
 * Telegram call (messages, reminders, alerts, webhook setup, file downloads)
 * stops here. Tests still exercise the real paths with their own fetch.
 */
export function telegramDisconnected(): boolean {
  return !process.env.VITEST;
}
