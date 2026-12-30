import { normalizeCategory } from "@/lib/finance/categories";
import type { RelativePeriod } from "@/lib/finance/dates";
import { talksOfADay } from "@/lib/finance/said-day";
import { parseModelOutput, type InterpretedAction } from "@/lib/finance/schemas";
import type { CategoryRecord } from "@/lib/finance/types";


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

function clean(text: string): string {
  return text.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");
}

function action(value: unknown): InterpretedAction | null {
  const parsed = parseModelOutput(JSON.stringify(value));
  return parsed.success ? parsed.data : null;
}

const PAID_FOR = /^(?:so )?(?:how much|what) (?:(?:have|did) i|i(?:'ve| have)?) (?:paid|pay|spent|spend) (?:for|on|at) (.+?)(?: (?:so far|in total|altogether|overall|to date))?$/;
const BRANDS = /^(?:netflix|spotify|dstv|icloud|uber|yango)$/;
const NOT_A_NAME = /\b(?:it|that|this|them|these|those|everything|anything|myself|me|average|and|or|vs|than|since|between|from|until|before|after|today|tonight|yesterday|now|day|year|\d{4})\b/;

function paidForName(said: string, categories: readonly CategoryRecord[]): string | null {
  const name = PAID_FOR.exec(said)?.[1];
  if (!name || name.split(" ").length > 3 || NOT_A_NAME.test(name) || talksOfADay(name)) return null;
  return BRANDS.test(name) || !normalizeCategory(name, "expense", categories) ? name : null;
}

export function basicQuestion(text: string, categories: readonly CategoryRecord[] = []): InterpretedAction | null {
  const said = clean(text);
  if (said.length > 60) return null;

  const name = paidForName(said, categories);
  if (name) return action({ type: "look_up", queries: [{ tool: "transactions", text: name, type: "expense" }] });

  const spend = /^(?:so )?(?:how much (?:did|have) i (?:spend|spent)|how much i(?:'ve| have)? spent|what did i spend|what have i spent|how much have i spent so far)(?: (?:in total|altogether|so far))? (.+)$/.exec(said);
  if (spend) {
    const period = PERIODS[spend[1].replace(/\b(?:so far|in total|altogether)\b/g, "").trim()];
    if (period) return action({ type: "get_spending_summary", period, detail: "total" });
  }

  const biggest = /^(?:so )?(?:what(?:'s| is| was| were) )?(?:my |the )?(?:biggest|largest) (?:single )?(?:spends?|spending|expenses?|purchases?|payments?)(?: (.+))?$/.exec(said);
  if (biggest) {
    const period = biggest[1] ? PERIODS[biggest[1].replace(/\bso far\b/g, "").trim()] : "this_month";
    if (period) return action({ type: "get_spending_summary", period, detail: "largest" });
  }

  const last = /^(?:show (?:me )?|list |what (?:were|are) )?(?:my )?(?:the )?last (\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten) (spends|spendings|expenses|payments|purchases)$/.exec(said);
  if (last) {
    const count = /^\d+$/.test(last[1]) ? Number(last[1]) : NUMBER_WORDS[last[1]];
    if (count >= 1 && count <= 20) return action({ type: "get_transaction_history", period: "this_year", kind: "spending", limit: count });
  }

  if (/^where(?:'s| is| has| did)? (?:all )?my money (?:going|gone|go)(?: this month)?$/.test(said)) {
    return action({ type: "get_spending_summary", period: "this_month", detail: "by_category" });
  }

  if (/^(?:please )?undo(?: (?:that|it|this|the last one|last one|the last entry|my last entry|the last thing))?(?: please)?$/.test(said)) {
    return action({ type: "delete_transaction", transaction_id: null, description_query: null, undo_last: true });
  }
  return null;
}
