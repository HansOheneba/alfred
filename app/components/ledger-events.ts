/** Said on this page when a payment is added, changed or removed outside chat, such as from Activity. */
export const LEDGER_CHANGED_EVENT = "alfred:ledger-changed";
const STORAGE_KEY = "alfred:ledger-changed";

/** Tells every open screen, in this tab and others, that the totals they show may be out of date. */
export function announceLedgerChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LEDGER_CHANGED_EVENT));
  try { window.localStorage.setItem(STORAGE_KEY, String(Date.now())); } catch { /* storage off: this tab still hears it */ }
}

/** Calls back whenever a payment changes outside this screen; returns the clean-up. */
export function onLedgerChange(callback: () => void): () => void {
  const storage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) callback(); };
  window.addEventListener(LEDGER_CHANGED_EVENT, callback);
  window.addEventListener("storage", storage);
  return () => { window.removeEventListener(LEDGER_CHANGED_EVENT, callback); window.removeEventListener("storage", storage); };
}
