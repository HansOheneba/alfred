import { describe, expect, it } from "vitest";

import type { InterpretRequest } from "@/lib/ai/model";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER, type StudioSettings } from "@/lib/config";
import { evalCaseSchema, loadCases, type EvalCase } from "@/lib/evals/cases";
import { runCase } from "@/lib/evals/run";
import type { InterpretedAction } from "@/lib/finance/schemas";

const SETTINGS = {
  ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
  supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
  authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
} as StudioSettings;

async function play(evalCase: EvalCase, answer: (request: InterpretRequest) => InterpretedAction) {
  const asked: InterpretRequest[] = [];
  const result = await runCase(evalCase, SETTINGS, { interpret: async (request) => { asked.push(request); return answer(request); }, voice: null });
  return { result, asked };
}

const saved = async (id: string) => (await loadCases()).find((item) => item.id === id)!;
const said = (say: string, final: Record<string, unknown> = {}, ...after: Record<string, unknown>[]) => evalCaseSchema.parse({ id: "said", title: say, source: "test", now: "2026-11-30T12:00:00.000Z", steps: [{ say }, ...after], final });
const saidAndSaved = (say: string, final: Record<string, unknown>) => said(say, final, { tap: "confirm" });

const LOAN_OR_GIFT: InterpretedAction = { type: "clarify", question: "Was that a loan or a gift?", offer: null };
const moneyIn = (description: string): InterpretedAction => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "income", amount: "50.00", currency: "GHS", category: "Gift", description, date: null, payment_method: null, notes: null }] });

describe("money handed to a person", () => {
  it("asks if it was a loan or a gift, and saves nothing yet", async () => {
    const { result } = await play(await saved("gave-person-asked"), () => LOAN_OR_GIFT);
    expect(result.problems).toEqual([]);
    expect(result.steps[0].reply).toBe("Was that a loan or a gift?");
  });

  it.each(["sent Sam 30", "gave Kofi 50 yesterday", "just gave Ama 20", "transferred Yaw 80"])("asks after %j too", async (text) => {
    const { result } = await play(said(text, { transactions: [] }), () => LOAN_OR_GIFT);
    expect(result.problems).toEqual([]);
    expect(result.steps[0]).toMatchObject({ reply: "Was that a loan or a gift?", asksToConfirm: false });
  });

  it("still files support to family without asking", async () => {
    const { result, asked } = await play(saidAndSaved("sent mum 150", { transactions: [{ type: "expense", amount: "150.00", category: "People" }] }), () => LOAN_OR_GIFT);
    expect(result.problems).toEqual([]);
    expect(asked).toHaveLength(0);
  });

  it.each(["mum sent me 50", "Kofi gave me 50"])("reads %j as money in, never as spending", async (text) => {
    const { result } = await play(saidAndSaved(text, { transactions: [{ type: "income", amount: "50.00" }] }), () => moneyIn("From family"));
    expect(result.problems).toEqual([]);
  });

  it("still saves a short spend Alfred asks about for no reason", async () => {
    const { result } = await play(said("gift card 50"), () => ({ type: "clarify", question: "What was that for?", offer: null }));
    expect(result.steps[0].reply).toContain("Gift card");
  });
});

describe("a budget for a category they don't have yet", () => {
  it("makes the category and saves the budget", async () => {
    const { result } = await play(await saved("budget-new-category"), () => ({ type: "set_budget", category: "Gadgets", amount: "1200.00", currency: null, period: null }) as unknown as InterpretedAction);
    expect(result.problems).toEqual([]);
  });
});

describe("what someone has paid for one thing", () => {
  const thisMonthOnly: InterpretedAction = { type: "get_spending_summary", period: null, category: "Subscriptions", detail: "total" };
  const fromRecords = (request: InterpretRequest): InterpretedAction => {
    const total = request.lookups?.flatMap((item) => item.lines).find((line) => line.startsWith("Total expense: "));
    return total ? { type: "chat", message: `You've paid ${total.slice("Total expense: ".length)} so far.`, topic: "money" } : thisMonthOnly;
  };

  it("counts every month and only that name", async () => {
    const { result, asked } = await play(await saved("lookup-claude-total"), fromRecords);
    expect(result.problems).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  const books = { transactions: [
    { date: "2026-08-02", type: "expense", amount: "85.00", category: "Subscriptions", description: "Netflix" },
    { date: "2026-11-02", type: "expense", amount: "85.00", category: "Subscriptions", description: "Netflix" },
    { date: "2026-10-02", type: "expense", amount: "300.00", category: "Food", description: "Melcom kitchen stuff" },
  ] };
  const question = (say: string, reply?: string) => evalCaseSchema.parse({ id: "said", title: say, source: "test", now: "2026-11-30T12:00:00.000Z", setup: books, steps: [{ say, expect: reply ? { reply } : {} }] });

  it.each([
    ["how much have I spent on Netflix?", "170\\.00"],
    ["How much did I pay for netflix in total", "170\\.00"],
    ["how much have i spent at melcom so far?", "300\\.00"],
  ])("answers %j from all the records", async (text, reply) => {
    const { result } = await play(question(text, reply), fromRecords);
    expect(result.problems).toEqual([]);
  });

  it.each([
    "How much have I spent on food?", "how much did I spend at Melcom last month?", "how much did I spend on Netflix in October?",
    "how much have I spent on Netflix since August?", "how much did I spend on that?", "how much did I spend on Netflix and Melcom?",
  ])("leaves %j to the model", async (text) => {
    const { asked } = await play(question(text), () => thisMonthOnly);
    expect(asked[0].lookups).toEqual([]);
  });
});
