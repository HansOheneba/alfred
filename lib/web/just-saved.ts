export type JustSaved = { item: string; amount: string; currency: string; category: string; at: number };

const KEY = "alfred:just-saved";
const FRESH_MS = 2 * 60_000;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function rememberSaved(storage: Storage | undefined, saved: Omit<JustSaved, "at">, now = Date.now()): void {
  try { storage?.setItem(KEY, JSON.stringify({ ...saved, at: now })); } catch {}
}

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
