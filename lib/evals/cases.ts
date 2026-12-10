import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";


const amount = z.string().regex(/^\d+\.\d{2}$/);

const paymentSchema = z.object({
  ref: z.string().min(1),
  direction: z.enum(["in", "out"]),
  amount,
  counterparty: z.string().default(""),
  occurredAt: z.string().datetime(),
  source: z.enum(["momo", "gcb", "absa", "hubtel"]).default("gcb"),
  status: z.literal("needs_label").default("needs_label"),
  asked: z.boolean().optional(),
  filedAs: z.object({ category: z.string(), description: z.string() }).optional(),
});

const stepSchema = z.object({
  say: z.string().min(1).optional(),
  tap: z.enum(["confirm", "cancel"]).optional(),
  ifAsked: z.boolean().optional(),
  replyTo: z.string().optional(),
  expect: z.object({
    asksToConfirm: z.boolean().optional(),
    savesNothing: z.boolean().optional(),
    reply: z.string().optional(),
    notReply: z.string().optional(),
    chart: z.object({ by: z.enum(["category", "merchant", "day", "week", "month"]).optional(), measure: z.enum(["spending", "income", "net"]).optional(), style: z.enum(["bar", "line", "donut", "table"]).optional(), compare: z.boolean().optional(), total: z.string().regex(/^-?\d+\.\d{2}$/).optional() }).optional(),
  }).prefault({}),
}).refine((step) => Boolean(step.say) !== Boolean(step.tap), "A step either says something or taps a button.");

export const evalCaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  source: z.string().min(1),
  tags: z.array(z.string()).default([]),
  now: z.string().datetime(),
  name: z.string().default("Hans"),
  setup: z.object({
    bankTexts: z.array(z.string()).default([]),
    payments: z.array(paymentSchema).default([]),
    notice: z.string().optional(),
    budgets: z.array(z.object({ category: z.string(), amount })).default([]),
    transactions: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), type: z.enum(["income", "expense"]), amount, category: z.string(), description: z.string() })).default([]),
    attention: z.array(z.object({ description: z.string().min(1), direction: z.enum(["in", "out"]), status: z.enum(["review", "hold"]).default("review"), amount, count: z.number().int().min(1).max(60).default(1), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).default([]),
    messages: z.array(z.object({ role: z.enum(["user", "assistant"]), body: z.string(), intent: z.string().optional() })).default([]),
  }).prefault({}),
  steps: z.array(stepSchema).min(1),
  final: z.object({
    payments: z.record(z.string(), z.enum(["needs_label", "recorded", "transfer", "lent", "borrowed", "repaid", "paid_back", "skipped", "invested"])).default({}),
    loans: z.array(z.object({ person: z.string(), owed: amount.optional(), owe: amount.optional() })).optional(),
    transactions: z.array(z.object({ type: z.enum(["income", "expense"]).optional(), amount, category: z.string().optional() })).optional(),
    sorted: z.array(z.object({ description: z.string(), status: z.enum(["confirmed", "excluded", "duplicate", "review", "hold"]), category: z.string().optional() })).optional(),
    budgets: z.array(z.object({ category: z.string(), amount, period: z.string().regex(/^\d{4}-\d{2}$/).optional() })).optional(),
    remembers: z.array(z.string()).optional(),
  }).prefault({}),
});

export type EvalCase = z.infer<typeof evalCaseSchema>;

export const CASES_DIR = path.join(process.cwd(), "evals", "cases");

export async function loadCases(directory = CASES_DIR): Promise<EvalCase[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
  const cases: EvalCase[] = [];
  for (const file of files) {
    const parsed = evalCaseSchema.safeParse(JSON.parse(await readFile(path.join(directory, file), "utf8")));
    if (!parsed.success) throw new Error(`${file}: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`);
    if (`${parsed.data.id}.json` !== file) throw new Error(`${file}: id must match the file name`);
    const refs = new Set(parsed.data.setup.payments.map((payment) => payment.ref));
    for (const ref of [parsed.data.setup.notice, ...parsed.data.steps.map((step) => step.replyTo), ...Object.keys(parsed.data.final.payments)]) {
      if (ref && !refs.has(ref)) throw new Error(`${file}: unknown payment ref "${ref}"`);
    }
    cases.push(parsed.data);
  }
  return cases;
}
