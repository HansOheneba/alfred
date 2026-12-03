/** One payment waiting on Confirm, read back from the card Alfred wrote for it. */
export type LogCard = {
  question: string;
  kind: "spent" | "in" | "aside";
  amount: string;
  category: string;
  /** What it was, when it isn't just the category's name. */
  description: string | null;
  /** YYYY-MM-DD */
  date: string;
};

const KINDS = { Spent: "spent", "Money in": "in", "Put aside": "aside" } as const;
const LINE = /^(Spent|Money in|Put aside): (.+)$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function isoDate(said: string): string | null {
  const match = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(said);
  const month = match ? MONTHS.indexOf(match[2]) : -1;
  return match && month >= 0 ? `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}` : null;
}

/**
 * A card for a single payment ("Save this?\nSpent: GH₵60.00 · Food · Dinner · 3 Dec 2026"), or null for any
 * other card, which keeps showing its words as they are.
 */
export function readLogCard(text: string): LogCard | null {
  // Cards written before the buttons spoke for themselves end in "Confirm or cancel.".
  const lines = text.replace(/\n\nConfirm or cancel\.$/, "").trim().split("\n");
  const last = lines.at(-1) ?? "";
  const match = LINE.exec(last);
  if (!match || lines.length < 2 || lines.slice(0, -1).some((line) => LINE.test(line) || /^\d+\. /.test(line))) return null;
  const parts = match[2].split(" · ");
  if (parts.length < 3 || parts.length > 4) return null;
  const date = isoDate(parts.at(-1)!);
  if (!date) return null;
  return {
    question: lines.slice(0, -1).join("\n").trim(),
    kind: KINDS[match[1] as keyof typeof KINDS],
    amount: parts[0],
    category: parts[1],
    description: parts.length === 4 ? parts[2] : null,
    date,
  };
}
