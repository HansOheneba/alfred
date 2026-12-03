import { categoryList } from "@/lib/finance/categories";
import { canonicalizeAmount } from "@/lib/finance/money";
import type { FinanceAction } from "@/lib/finance/schemas";
import type { FinanceStore } from "@/lib/finance/store";
import type { CategoryRecord, ProcessedUpdateRecord } from "@/lib/finance/types";

const SUMMARY_KINDS = ["spending", "income", "budget", "history", "overview", "record", "correction"] as const;
const DETAILS = ["total", "by_category", "largest", "comparison"] as const;

export type ConversationContext = {
  rangeStart: string;
  rangeEnd: string;
  category: string | null;
  detail: (typeof DETAILS)[number] | null;
  summaryKind: (typeof SUMMARY_KINDS)[number];
  transactionId: string | null;
  pendingActionId: string | null;
};

/** Completed updates scanned for the last saved context, newest first. */
const CONTEXT_LOOKBACK = 20;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function conversationContext(value: unknown): ConversationContext | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.rangeStart !== "string" || !DATE.test(record.rangeStart)) return null;
  if (typeof record.rangeEnd !== "string" || !DATE.test(record.rangeEnd)) return null;
  if (record.rangeStart > record.rangeEnd) return null;
  if (typeof record.summaryKind !== "string" || !(SUMMARY_KINDS as readonly string[]).includes(record.summaryKind)) {
    return null;
  }
  const detail = record.detail;
  if (detail != null && (typeof detail !== "string" || !(DETAILS as readonly string[]).includes(detail))) {
    return null;
  }
  return {
    rangeStart: record.rangeStart,
    rangeEnd: record.rangeEnd,
    category: typeof record.category === "string" && record.category ? record.category : null,
    detail: detail == null ? null : (detail as ConversationContext["detail"]),
    summaryKind: record.summaryKind as ConversationContext["summaryKind"],
    transactionId: typeof record.transactionId === "string" && record.transactionId ? record.transactionId : null,
    pendingActionId: typeof record.pendingActionId === "string" && record.pendingActionId ? record.pendingActionId : null,
  };
}

export function latestConversation(rows: ProcessedUpdateRecord[], userId: string): ConversationContext | null {
  const own = rows
    .filter((row) => row.userId === userId && row.status === "completed")
    .sort((left, right) => right.rowNumber - left.rowNumber);
  for (const row of own) {
    const context = contextFromReference(row.resultReference);
    if (context) return context;
  }
  return null;
}

export function contextFromReference(raw: string): ConversationContext | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object") return null;
    return conversationContext((value as { context?: unknown }).context);
  } catch {
    return null;
  }
}

export async function readConversation(store: FinanceStore, userId: string): Promise<ConversationContext | null> {
  return latestConversation(await store.latestCompletedUpdates(userId, CONTEXT_LOOKBACK), userId);
}

const NEW_AMOUNT = [
  /^(?:(?:no|sorry|oops),?\s+)?(?:make|change)\s+(?:that|it|this)\s+(?:to\s+)?(\d[\d,]*(?:\.\d{1,2})?)$/i,
  /^(?:(?:no|sorry|oops),?\s+)?actually,?\s+(?:it\s+was\s+|it'?s\s+|make\s+it\s+)?(\d[\d,]*(?:\.\d{1,2})?)$/i,
];

/**
 * A new amount for what was just saved or changed: "make that 22", "change that to 22", "actually 22".
 * Read without the model, as a change to that entry's amount only.
 */
export function amountFix(text: string, context: ConversationContext | null): Extract<FinanceAction, { type: "correct_transaction" }> | null {
  if (!context?.transactionId || (context.summaryKind !== "record" && context.summaryKind !== "correction")) return null;
  const said = text.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "").replace(/[’]/g, "'");
  const figure = NEW_AMOUNT.map((pattern) => pattern.exec(said)?.[1]).find(Boolean);
  const amount = figure ? canonicalizeAmount(figure.replace(/,/g, "")) : null;
  if (!amount || Number(amount) <= 0) return null;
  return { type: "correct_transaction", transaction_id: context.transactionId, description_query: null, changes: { amount } };
}

function mentionsNewPeriod(text: string): boolean {
  return /\b(today|yesterday|this week|last week|this month|last month|this year|january|february|march|april|may|june|july|august|september|october|november|december|20\d{2})\b/i.test(
    text,
  );
}

function isBreakdownRequest(text: string): boolean {
  const value = text.toLowerCase().replace(/['’]/g, "");
  if (/\b(breakdown|by categor|other categor|where else did i|anything else i spent|break (it|that|this) down)\b/.test(value)) {
    return true;
  }
  if (/\bwhat else\b/.test(value) && /\b(spend|spent|money|categor|that|those)\b/.test(value)) return true;
  if (/\b(spent|spend) it on\b/.test(value)) return true;
  if (/\bwhere did (it|that|the money) go\b/.test(value)) return true;
  return /\b(what|where)\b/.test(value) && /\b(spent|spend|spending)\b/.test(value) && /\b(on|categor(?:y|ies))\b/.test(value);
}

function categoryMentioned(text: string, custom: readonly CategoryRecord[]): string | null {
  return [...categoryList("expense", custom)].sort((a, b) => b.length - a.length).find((category) => {
    const escaped = category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(text);
  }) ?? null;
}

function hasExplicitRange(action: {
  period?: string | null;
  month?: number | null;
  start_date?: string | null;
  end_date?: string | null;
}): boolean {
  return Boolean(action.period || action.month || action.start_date || action.end_date);
}

export function applyFollowUp(
  text: string,
  action: FinanceAction,
  context: ConversationContext | null,
  custom: readonly CategoryRecord[] = [],
): FinanceAction {
  if (isBreakdownRequest(text)) {
    const named = categoryMentioned(text, custom);
    if (!mentionsNewPeriod(text) && context) {
      return {
        type: "get_spending_summary",
        detail: named ? "total" : "by_category",
        continue_previous: true,
        period: null,
        month: null,
        year: null,
        start_date: context.rangeStart,
        end_date: context.rangeEnd,
        category: named,
      };
    }
    if (action.type === "get_spending_summary") {
      return { ...action, category: named, detail: named ? "total" : "by_category" };
    }
  }
  if (action.type === "get_spending_summary" && action.continue_previous && context && !hasExplicitRange(action)) {
    const detail = action.detail === "largest" || action.detail === "comparison" ? action.detail : (action.detail ?? "by_category");
    return {
      ...action,
      detail,
      period: null,
      month: null,
      year: null,
      start_date: context.rangeStart,
      end_date: context.rangeEnd,
    };
  }
  return action;
}
