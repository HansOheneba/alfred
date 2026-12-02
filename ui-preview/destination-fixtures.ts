import type { AboutNote } from "@/lib/notebook/store";
import type { KnownPerson } from "@/lib/web/people";
import type { ReviewItem } from "@/lib/web/review";

import { previewLedger } from "./fixture";

/** Artificial companion data for navigating the local UI study. Never seed it. */
export const previewReview: ReviewItem[] = previewLedger.bank.needsLabel.map((item) => ({
  id: item.id,
  direction: item.direction,
  amount: item.amount,
  currency: item.currency,
  occurredAt: item.occurredAt,
  who: item.counterparty,
  payeeKey: item.counterparty.toLowerCase().replaceAll(" ", "-"),
  payee: item.counterparty === "Corner store" ? "card" : "person",
  purpose: "",
  owed: null,
  owe: item.counterparty === "Mika" ? "200.00" : null,
}));

export const previewPeople: KnownPerson[] = [
  { personKey: "demo-sam", name: "Sam", note: "A friend who is paying back a shared purchase.", filing: "" },
  { personKey: "demo-mika", name: "Mika", note: "A friend who helped with a one-off expense.", filing: "" },
];

export const previewAbout: AboutNote[] = [
  { id: "demo-note-budgets", note: "I keep separate budgets for food, transport and personal spending.", account: null, createdAt: "2026-10-01T12:00:00Z" },
];
