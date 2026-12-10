export const LEDGER_CHANGED_EVENT = "alfred:ledger-changed";
const STORAGE_KEY = "alfred:ledger-changed";

export function announceLedgerChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LEDGER_CHANGED_EVENT));
  try { window.localStorage.setItem(STORAGE_KEY, String(Date.now())); } catch {}
}

export function onLedgerChange(callback: () => void): () => void {
  const storage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) callback(); };
  window.addEventListener(LEDGER_CHANGED_EVENT, callback);
  window.addEventListener("storage", storage);
  return () => { window.removeEventListener(LEDGER_CHANGED_EVENT, callback); window.removeEventListener("storage", storage); };
}
