import type { RelativePeriod } from "@/lib/finance/dates";
import { parseModelOutput, type InterpretedAction } from "@/lib/finance/schemas";

/**
 * The everyday questions with one right answer: how much was spent in a
 * period, the biggest spend, the last few spends, where the money is going, and undo. These skip
 * the model, so they're answered the same way every time and cost nothing.
 */

const PERIODS: Record<string, RelativePeriod> = {
  today: "today",
  yesterday: "yesterday",
  "this week": "this_week",
  "last week": "last_week",
  "this month": "this_month",
  "last month": "last_month",
  "this year": "this_year",
};

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Their words, lowercased, with curly quotes and the closing question mark or full stop dropped. */
function clean(text: string): string {
  return text.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");
}

function action(value: unknown): InterpretedAction | null {
  const parsed = parseModelOutput(JSON.stringify(value));
  return parsed.success ? parsed.data : null;
}

/** The fixed action for one of these questions, or null when the message is anything else. */
export function basicQuestion(text: string): InterpretedAction | null {
  const said = clean(text);
  if (said.length > 60) return null;

  // "how much did I spend today", "how much have I spent this month", "what did I spend last week"
  const spend = /^(?:so )?(?:how much (?:did|have) i (?:spend|spent)|how much i(?:'ve| have)? spent|what did i spend|what have i spent|how much have i spent so far)(?: (?:in total|altogether|so far))? (.+)$/.exec(said);
  if (spend) {
    const period = PERIODS[spend[1].replace(/\b(?:so far|in total|altogether)\b/g, "").trim()];
    if (period) return action({ type: "get_spending_summary", period, detail: "total" });
  }

  // "biggest spend", "what's my biggest spend this month", "largest expense last week"
  const biggest = /^(?:so )?(?:what(?:'s| is| was| were) )?(?:my |the )?(?:biggest|largest) (?:single )?(?:spends?|spending|expenses?|purchases?|payments?)(?: (.+))?$/.exec(said);
  if (biggest) {
    const period = biggest[1] ? PERIODS[biggest[1].replace(/\bso far\b/g, "").trim()] : "this_month";
    if (period) return action({ type: "get_spending_summary", period, detail: "largest" });
  }

  // "last 5 spends", "show my last three expenses", "my last 10 payments"
  const last = /^(?:show (?:me )?|list |what (?:were|are) )?(?:my )?(?:the )?last (\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten) (spends|spendings|expenses|payments|purchases)$/.exec(said);
  if (last) {
    const count = /^\d+$/.test(last[1]) ? Number(last[1]) : NUMBER_WORDS[last[1]];
    if (count >= 1 && count <= 20) return action({ type: "get_transaction_history", period: "this_year", kind: "spending", limit: count });
  }

  // "where's my money going", "where is my money going this month"
  if (/^where(?:'s| is| has| did)? (?:all )?my money (?:going|gone|go)(?: this month)?$/.test(said)) {
    return action({ type: "get_spending_summary", period: "this_month", detail: "by_category" });
  }

  // "undo", "undo that", "undo the last one"
  if (/^(?:please )?undo(?: (?:that|it|this|the last one|last one|the last entry|my last entry|the last thing))?(?: please)?$/.test(said)) {
    return action({ type: "delete_transaction", transaction_id: null, description_query: null, undo_last: true });
  }
  return null;
}
