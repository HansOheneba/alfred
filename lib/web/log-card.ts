export type LogCard = {
  question: string;
  kind: "spent" | "in" | "aside";
  amount: string;
  category: string;
  description: string | null;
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

export function readLogCard(text: string): LogCard | null {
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
