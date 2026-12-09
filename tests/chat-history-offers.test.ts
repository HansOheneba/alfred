import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/chat/route";

// Found by running the real app as a new person: five spends in one category and no suggestion ever
// came. The web app reads the conversation in parts, and the "history" part skipped the step that
// posts a suggestion once it's been earned; only the older whole-thread read did it.
const mocks = vi.hoisted(() => ({ auth: vi.fn(), profile: vi.fn(), history: vi.fn(), post: vi.fn(), openOffers: vi.fn(), choices: vi.fn(), log: vi.fn() }));
const plain = { id: "said-1", role: "assistant" as const, body: "Recorded.", channel: "web" as const, createdAt: "2026-12-02T08:59:00.000Z", clientId: null };
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.auth }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: { projectRef: "synthetic-only" } }) }));
vi.mock("@/lib/accounts/settings-store", () => ({ openAccount: async () => "ready" }));
vi.mock("@/lib/accounts/supabase-directory", () => ({ createSupabaseAccountDirectory: () => ({ loadOwner: mocks.profile }) }));
vi.mock("@/lib/accounts/supabase-messages", () => ({ createSupabaseMessageLog: () => ({ listRecent: mocks.history }) }));
vi.mock("@/lib/studio/handle", () => ({ createStudioDeps: () => ({ synthetic: true }), handleProfileTurn: vi.fn(), openChoices: mocks.choices, waitingNoticeChoices: async () => new Map() }));
vi.mock("@/lib/web/chat-budget-offers", () => ({ postBudgetOffersSafely: mocks.post, openBudgetOffers: mocks.openOffers }));
vi.mock("@/lib/supabase/connection", () => ({ query: async () => [] }));
vi.mock("@/lib/log", () => ({ logError: mocks.log }));

const ownerId = "00000000-0000-4000-8000-000000000001";
const profile = { profileId: ownerId, preferredName: "Kasia", currency: "PLN", timezone: "Europe/Warsaw" };
const offer = { id: "offer-1", role: "assistant" as const, body: "You've spent 180 zł on utilities this week. Want a monthly utilities budget of 770 zł?", channel: "web" as const, createdAt: "2026-12-02T09:00:00.000Z", clientId: "budget_offer_utilities_20261202", intent: "budget_offer", budgetOffer: { category: "Utilities", minor: 77_000, currency: "PLN" } };
let posted: boolean;

const read = async (query = "") => {
  const response = await GET(new Request(`https://alfred.test/api/chat${query}`));
  return { status: response.status, body: await response.json() as { ok: boolean; messages: { id: string; budgetOffer?: { category: string; open: boolean } }[] } };
};

beforeEach(() => {
  vi.clearAllMocks();
  posted = false;
  mocks.auth.mockResolvedValue({ id: ownerId });
  mocks.profile.mockResolvedValue(profile);
  // Posting adds the suggestion to the conversation; a read before that doesn't have it yet.
  mocks.post.mockImplementation(async () => { posted = true; return 1; });
  mocks.history.mockImplementation(async () => (posted ? [plain, offer] : [plain]));
  mocks.openOffers.mockResolvedValue(new Set([offer.id]));
  mocks.choices.mockResolvedValue([]);
});

describe("a budget suggestion in chat, the way the web app reads the conversation", () => {
  it("is posted when chat opens, and is there in what that same open shows", async () => {
    const { status, body } = await read("?part=history");
    expect(status).toBe(200);
    expect(mocks.post).toHaveBeenCalledExactlyOnceWith(profile, expect.anything(), expect.anything());
    expect(body.messages.map((message) => message.id)).toEqual([plain.id, offer.id]);
    expect(body.messages[1].budgetOffer).toMatchObject({ category: "Utilities", open: true });
  });

  it("reads the history once when nothing new was earned", async () => {
    mocks.post.mockResolvedValue(0);
    const { body } = await read("?part=history");
    expect(body.messages.map((message) => message.id)).toEqual([plain.id]);
    expect(mocks.history).toHaveBeenCalledTimes(1);
  });

  it("never keeps the conversation from loading", async () => {
    mocks.post.mockRejectedValue(new Error("offer step away"));
    expect((await read("?part=history")).body.messages).toHaveLength(1);
    mocks.profile.mockRejectedValue(new Error("profile away"));
    const { status, body } = await read("?part=history");
    expect(status).toBe(200);
    expect(body.messages).toHaveLength(1);
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("is still posted by the whole-thread read, and never by the lighter parts", async () => {
    await read();
    expect(mocks.post).toHaveBeenCalledTimes(1);
    mocks.post.mockClear();
    await read("?part=choices");
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
