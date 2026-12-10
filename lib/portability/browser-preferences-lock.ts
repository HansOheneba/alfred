export const BROWSER_PREFERENCES_LOCK = "alfred-browser-preferences";

export function browserPreferenceLocksAvailable(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.locks?.request === "function";
}

export async function serializeBrowserPreferenceWrite<T>(operation: () => Promise<T> | T): Promise<T> {
  if (browserPreferenceLocksAvailable()) return await navigator.locks.request(BROWSER_PREFERENCES_LOCK, async () => await operation());
  return await operation();
}
