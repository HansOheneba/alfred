import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  owner: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  load: vi.fn(),
  turn: vi.fn(),
  appended: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/web/api", async (original) => ({ ...(await original<typeof import("@/lib/web/api")>()), requireOwner: mocks.owner }));
vi.mock("@/lib/ocr/read-image", async (original) => ({ ...(await original<typeof import("@/lib/ocr/read-image")>()), readImageText: mocks.read }));
vi.mock("@/lib/accounts/chat-images", async (original) => ({ ...(await original<typeof import("@/lib/accounts/chat-images")>()), saveChatImage: mocks.save, readChatImage: mocks.load }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { async allow() { return true; } } }));
vi.mock("@/lib/backoffice/model-calls", () => ({ modelMeter: () => undefined }));
vi.mock("@/lib/ocr/screenshot-turn", () => ({ bankScreenshotReply: async () => null }));
vi.mock("@/lib/accounts/supabase-messages", () => ({
  createSupabaseMessageLog: () => ({
    listByClientId: async () => [],
    append: async (message: Record<string, unknown>) => { mocks.appended.push(message); return { id: "m", createdAt: "", ...message }; },
  }),
}));
vi.mock("@/lib/studio/handle", () => ({
  createStudioDeps: (settings: unknown) => ({ settings }),
  handleProfileTurn: mocks.turn,
}));

import { GET } from "@/app/api/chat/image/[clientId]/route";
import { POST } from "@/app/api/chat/image/route";
import { historyBody } from "@/lib/ai/features";
import { interpretMessage, withPicture } from "@/lib/ai/model";
import { screenshotBody, shownUserText } from "@/lib/ocr/screenshot-body";

const CLIENT = "00000000-0000-4000-8000-0000000000c1";
const OWNER = "00000000-0000-4000-8000-0000000000a1";
const jpeg = (size = 64) => new Blob([new Uint8Array(size).fill(7)], { type: "image/jpeg" });
const post = (parts: Record<string, Blob | string>) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(parts)) form.set(key, value);
  return POST(new Request("https://fictional.invalid/api/chat/image", { method: "POST", body: form }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.appended.length = 0;
  mocks.owner.mockResolvedValue({ profile: { profileId: OWNER }, settings: { supabase: {}, ai: { apiKey: "k", model: "claude-haiku-5-5" }, google: null } });
  mocks.read.mockResolvedValue({ text: "SHOPRITE\nTotal GHS 84.50", kind: "receipt", engine: "claude" });
  mocks.turn.mockResolvedValue({ text: "Log GHS 84.50 at Shoprite?", messages: [] });
});

describe("a picture sent in Chat", () => {
  it("keeps the small copy for their bubble, and the words read from it with the message", async () => {
    const response = await post({ clientId: CLIENT, image: jpeg(), preview: jpeg(32) });
    expect(response.status).toBe(200);
    expect(mocks.save).toHaveBeenCalledWith({}, OWNER, CLIENT, expect.objectContaining({ mime: "image/jpeg" }));
    expect(mocks.save.mock.calls[0][3].bytes).toHaveLength(32);
    expect(mocks.appended[0]).toMatchObject({ role: "user", body: "📷 Screenshot\nSHOPRITE\nTotal GHS 84.50", image: true });
  });

  it("hands the picture itself to Alfred's reply on that turn", async () => {
    await post({ clientId: CLIENT, image: jpeg(), preview: jpeg(32) });
    const [, input, deps] = mocks.turn.mock.calls[0];
    expect(input.text).toBe("📷 Screenshot\nSHOPRITE\nTotal GHS 84.50");
    expect(deps.settings.picture).toEqual({ mime: "image/jpeg", base64: Buffer.from(new Uint8Array(64).fill(7)).toString("base64") });
  });

  it("still answers without a copy to show when the browser couldn't make one", async () => {
    await post({ clientId: CLIENT, image: jpeg() });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.appended[0]).not.toHaveProperty("image");
  });

  it("keeps their picture in the chat when it couldn't be read, and says to try again", async () => {
    mocks.read.mockRejectedValue(new Error("reader down"));
    const response = await post({ clientId: CLIENT, image: jpeg(), preview: jpeg(32) });
    expect(response.status).toBe(500);
    expect(mocks.appended).toEqual([expect.objectContaining({ role: "user", body: "📷 Screenshot", image: true })]);
    expect(mocks.turn).not.toHaveBeenCalled();
  });

  it("turns away HEIC, which the model can't read, before any model call", async () => {
    const response = await post({ clientId: CLIENT, image: new Blob([new Uint8Array(8)], { type: "image/heic" }) });
    expect(response.status).toBe(415);
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("serves a picture only to its owner, privately", async () => {
    mocks.load.mockResolvedValue({ mime: "image/jpeg", bytes: Buffer.from([1, 2, 3]) });
    const response = await GET(new Request("https://fictional.invalid"), { params: Promise.resolve({ clientId: CLIENT }) });
    expect(mocks.load).toHaveBeenCalledWith({}, OWNER, CLIENT);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toMatch(/^private/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    mocks.load.mockResolvedValue(null);
    expect((await GET(new Request("https://fictional.invalid"), { params: Promise.resolve({ clientId: CLIENT }) })).status).toBe(404);
    expect((await GET(new Request("https://fictional.invalid"), { params: Promise.resolve({ clientId: "../x" }) })).status).toBe(404);
  });
});

describe("what the model and the bubble see", () => {
  it("puts the picture before the words in this turn's message", async () => {
    const complete = vi.fn(async () => JSON.stringify({ type: "chat", message: "That's a Shoprite receipt." }));
    await interpretMessage({ apiKey: "k", model: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5" }, {
      text: "📷 Screenshot\nTotal 84.50", picture: { mime: "image/jpeg", base64: "AAAA" }, timezone: "Africa/Accra", currency: "GHS", now: new Date("2026-12-07T10:00:00Z"), recent: [],
    }, fetch, complete);
    const messages = (complete.mock.calls[0] as unknown as [unknown, { role: string; content: unknown }[]])[1];
    expect(messages.at(-1)?.content).toEqual([{ type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }, { type: "text", text: "📷 Screenshot\nTotal 84.50" }]);
    expect(withPicture("hi", { mime: "image/heic", base64: "AAAA" })).toBe("hi");
    expect(withPicture("hi", null)).toBe("hi");
  });

  it("remembers what a picture showed in later turns", () => {
    expect(historyBody({ body: screenshotBody("Total GHS 84.50"), image: true })).toBe("[Picture they sent, with the words read from it] 📷 Screenshot\nTotal GHS 84.50");
    expect(screenshotBody("  ")).toBe("📷 Screenshot");
  });

  it("shows the label alone in a bubble with no picture, never the words read from it", () => {
    expect(shownUserText("📷 Screenshot\nTotal GHS 84.50")).toBe("📷 Screenshot");
    expect(shownUserText("Spent 10 on lunch")).toBe("Spent 10 on lunch");
  });
});

describe("a picture sent again after it couldn't be read", () => {
  it("keeps the words read the second time, and never lets a different message overwrite it", async () => {
    const { MemoryMessageLog } = await import("@/lib/accounts/messages");
    const log = new MemoryMessageLog();
    const first = { ownerId: OWNER, role: "user" as const, body: "📷 Screenshot", channel: "web" as const, clientId: CLIENT, image: true as const };
    await log.append(first);
    await log.append({ ...first, body: "📷 Screenshot\nTotal GHS 84.50" });
    await log.append({ ...first, body: "Something else" });
    expect((await log.listByClientId(OWNER, CLIENT)).map((item) => item.body)).toEqual(["📷 Screenshot\nTotal GHS 84.50"]);
  });
});
