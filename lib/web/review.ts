import { titleCase } from "@/lib/bank/ingest";
import { payeeKey, purposeOf } from "@/lib/bank/parse";
import { classifyPayee } from "@/lib/bank/payees";
import { createSupabaseBankStore } from "@/lib/bank/store";
import type { StudioSettings, UserProfile } from "@/lib/config";
import { createSupabaseLoanStore, findPerson, loanBalances } from "@/lib/finance/loans";
import { bankTextsOn } from "@/lib/bank/switch";

export type ReviewItem = {
  id: string;
  direction: "in" | "out";
  amount: string;
  currency: string;
  occurredAt: string;
  who: string;
  payeeKey: string;
  payee: "person" | "channel" | "card";
  purpose: string;
  owed: string | null;
  owe: string | null;
};

export async function loadReview(profile: UserProfile, settings: StudioSettings): Promise<ReviewItem[]> {
  const [held, loans] = await Promise.all([
    (bankTextsOn() ? createSupabaseBankStore(settings.supabase).listMessages(profile.profileId, "needs_label") : Promise.resolve([])),
    createSupabaseLoanStore(settings.supabase).list(profile.profileId),
  ]);
  const all = loanBalances(loans);
  const balances = all.filter((item) => Number(item.owed) > 0);
  const lenders = all.filter((item) => Number(item.owe) > 0);
  return held
    .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
    .map((message) => {
      const named = message.counterparty && !/^gcb/i.test(message.counterparty) ? titleCase(message.counterparty) : "";
      const kind = classifyPayee(message.counterparty).kind;
      const debtor = message.direction === "in" && named ? findPerson(balances, named) : null;
      const lender = message.direction === "out" && named ? findPerson(lenders, named) : null;
      return {
        id: message.id,
        direction: message.direction,
        amount: message.amount,
        currency: message.currency,
        occurredAt: message.occurredAt,
        who: named || "GCB card",
        payeeKey: named ? payeeKey(message.counterparty) : "",
        payee: !named ? "card" : kind === "channel" ? "channel" : "person",
        owed: debtor ? debtor.owed : null,
        owe: lender ? lender.owe : null,
        purpose: purposeOf(message),
      };
    });
}
