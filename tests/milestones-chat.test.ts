import { describe, expect, it, vi } from "vitest";

import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceAction } from "@/lib/finance/schemas";
import type { MilestoneNote } from "@/lib/milestones/progress";
import { saysNothingToday } from "@/lib/reminders/checkin-chat";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { NOW, profile, settings } from "./helpers";

const NOTE: MilestoneNote = { kind: "week", done: ["2026-10-11"], title: "1 of 7 days this week", sub: "Two more to reach your weekly goal.", chip: null };

function deps(interpret: StudioDeps["interpret"]) {
  const base = settings({ authorizedUserIds: [42] });
  const checkIn = vi.fn<NonNullable<StudioDeps["checkIn"]>>(async () => NOTE);
  const messages = new MemoryMessageLog();
  let updates = 1_000;
  let actions = 0;
  const built: StudioDeps = {
    settings: {
      ai: base.ai!,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "test-password" },
      authorizedUserIds: base.authorizedUserIds,
      timezone: base.timezone,
      currency: base.currency,
      confirmTransactions: base.confirmTransactions,
      google: null,
    },
    store: new MemoryFinanceStore(),
    interpret,
    now: () => NOW,
    createId: () => "3f2a1c4e-2222-4222-8222-222222222222",
    createActionId: () => `actionid${String(++actions).padStart(4, "0")}`,
    nextUpdateId: () => updates++,
    messages,
    checkIn,
  };
  return { built, checkIn, messages };
}

const lunch = async (): Promise<FinanceAction> => ({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount: "45.00", currency: "GHS", category: "Food", description: "Lunch", date: null }],
});

describe("Milestones in chat", () => {
  it("puts the card under Alfred's answer when a log is confirmed", async () => {
    const { built, checkIn } = deps(lunch);
    const card = await handleProfileTurn(profile(), { text: "I spent GH₵45 on lunch", clientId: "turn-lunch-0001" }, built);
    expect(checkIn).not.toHaveBeenCalled();
    const saved = await handleProfileTurn(profile(), { decision: "confirm", actionId: card.actionId!, clientId: "confirm-lunch-0001" }, built);
    expect(checkIn).toHaveBeenCalledWith(expect.any(String), expect.any(String), NOW, "log");
    expect(saved.messages?.map((message) => message.milestone ? "card" : message.role)).toEqual(["user", "assistant", "card"]);
    expect(saved.messages?.at(-1)?.milestone).toEqual(NOTE);
  });

  it("earns nothing when the log is cancelled", async () => {
    const { built, checkIn } = deps(lunch);
    const card = await handleProfileTurn(profile(), { text: "I spent GH₵45 on lunch", clientId: "turn-lunch-0002" }, built);
    const cancelled = await handleProfileTurn(profile(), { decision: "cancel", actionId: card.actionId!, clientId: "cancel-lunch-0002" }, built);
    expect(checkIn).not.toHaveBeenCalled();
    expect(cancelled.messages?.some((message) => message.milestone)).toBe(false);
  });

  it("treats a typed \"nothing to log\" like the button, with no model call", async () => {
    const interpret = vi.fn(lunch);
    const { built, checkIn } = deps(interpret);
    const reply = await handleProfileTurn(profile(), { text: "Nothing to log", clientId: "turn-nothing-001" }, built);
    expect(interpret).not.toHaveBeenCalled();
    expect(checkIn).toHaveBeenCalledWith(expect.any(String), expect.any(String), NOW, "nothing");
    expect(reply.text).toMatch(/nothing today/i);
    expect(reply.messages?.at(-1)).toMatchObject({ intent: "milestone:week", milestone: NOTE });
  });

  it("reads \"Nothing.\" as the answer to Alfred's own question, not as nothing to log today", async () => {
    const interpret = vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Okay, I won't log the GH₵2,000." }));
    const { built, checkIn, messages } = deps(interpret);
    await messages.append({ ownerId: profile().profileId, role: "user", channel: "web", body: "Spent 2000", clientId: "turn-spent-0001" });
    await messages.append({ ownerId: profile().profileId, role: "assistant", channel: "web", body: "What was the GH₵2,000 for?", clientId: "turn-spent-0001" });
    const reply = await handleProfileTurn(profile(), { text: "Nothing.", clientId: "turn-nothing-002" }, built);
    expect(checkIn).not.toHaveBeenCalled();
    expect(interpret).toHaveBeenCalled();
    expect(reply.text).not.toMatch(/nothing today/i);
  });

  it("still counts \"Nothing\" after a check-in reminder", async () => {
    const { built, checkIn, messages } = deps(lunch);
    await messages.append({ ownerId: profile().profileId, role: "assistant", channel: "web", body: "Should I still check in this afternoon?", clientId: "checkin_ask", intent: "checkin:ask" });
    await handleProfileTurn(profile(), { text: "nothing", clientId: "turn-nothing-003" }, built);
    expect(checkIn).toHaveBeenCalled();
  });

  it("knows the ways people say there's nothing today, and nothing else", () => {
    for (const said of ["nothing", "Nothing to log.", "nothing today", "No spending today", "I didn't spend anything today", "didn’t spend anything"]) expect(saysNothingToday(said)).toBe(true);
    for (const said of ["nothing for lunch was 20", "why nothing?", "spent nothing on food but 40 on bolt", "nothing much, how are you"]) expect(saysNothingToday(said)).toBe(false);
  });
});
