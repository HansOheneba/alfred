/**
 * The Accounts area (/accounts with All activity, Needs attention, Refunds &
 * loans and Subscriptions, plus /review) isn't finished. It stays out of the
 * app, and nothing links to it, until NEXT_PUBLIC_ALFRED_ACCOUNTS is "on".
 * The code and the data behind it are kept as they are.
 */
export function accountsAreaOn(value = process.env.NEXT_PUBLIC_ALFRED_ACCOUNTS): boolean {
  return value?.trim().toLowerCase() === "on";
}
