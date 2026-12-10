export function telegramDisconnected(): boolean {
  return !process.env.VITEST;
}
