/**
 * How removing a payment is worded, the same in chat and in Activity. Removing is a
 * soft delete: the row is kept with status "deleted" and leaves every list and total,
 * which is why chat's "undo" can still put it back for a while.
 */
export const REMOVE_NOTE = "This removes it from your records and totals.";

/** "Remove Okada (GH₵7.00, 30 Nov 2026)?" */
export const removeQuestion = (what: string) => `Remove ${what}?`;
