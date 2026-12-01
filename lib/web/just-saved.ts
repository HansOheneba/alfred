/**
 * A payment filled in by hand in chat, remembered for a moment so the tab they go back to can say
 * it was saved. It lives in this browser tab only and is read once.
 */
export type JustSaved = { item: string; amount: string; currency: string; category: string; at: number };

const KEY = "alfred:just-saved";
/** Older than this, it is no longer news. */
const FRESH_MS = 2 * 60_000;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function rememberSaved(storage: Storage | undefined, saved: Omit<JustSaved, "at">, now = Date.now()): void {
  try { storage?.setItem(KEY, JSON.stringify({ ...saved, at: now })); } catch { /* Storage can be off; the saved line in chat already said it. */ }
}

/** The payment saved by hand a moment ago, taken out so it is only ever announced once. */
export function takeSaved(storage: Storage | undefined, now = Date.now()): JustSaved | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    storage?.removeItem(KEY);
    const saved = JSON.parse(raw) as Partial<JustSaved>;
    if (typeof saved.item !== "string" || typeof saved.amount !== "string" || typeof saved.currency !== "string" || typeof saved.category !== "string" || typeof saved.at !== "number") return null;
    return now - saved.at <= FRESH_MS && now >= saved.at ? (saved as JustSaved) : null;
  } catch {
    return null;
  }
}
