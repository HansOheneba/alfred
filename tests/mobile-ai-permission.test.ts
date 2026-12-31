import { describe, expect, it, vi } from "vitest";

import { createAiPermission, type AiIO } from "../apps/mobile/src/lib/ai-store";
import { AI_PERMISSION, AI_TEXT, agreed } from "../apps/mobile/src/lib/ai-view";

const AMA = "owner-ama";
const KOFI = "owner-kofi";

function setup(kept: Record<string, string> = {}) {
  const phone = { kept: { ...kept }, texts: null as boolean | null, broken: false };
  const io = {
    read: vi.fn(async (ownerId: string) => phone.kept[ownerId] ?? null),
    save: vi.fn(async (ownerId: string) => { phone.kept[ownerId] = AI_PERMISSION; }),
    forget: vi.fn(async (ownerId: string) => { delete phone.kept[ownerId]; }),
    allowTexts: vi.fn(async (_ownerId: string, allowed: boolean) => {
      if (phone.broken) throw new Error("The keychain said no");
      phone.texts = allowed;
    }),
    hideKeyboard: vi.fn(),
  } satisfies AiIO;
  return { phone, io, ai: createAiPermission(io) };
}

async function signedIn(kept?: Record<string, string>) {
  const it = setup(kept);
  await it.ai.follow(AMA);
  return it;
}

it("counts only a yes to the current wording", () => {
  expect(agreed(AI_PERMISSION)).toBe(true);
  expect(agreed("2026-01-01")).toBe(false);
  expect(agreed(null)).toBe(false);
});

it("names who gets the data and each kind they get", () => {
  for (const said of ["Anthropic", "chats", "photos", "payment texts", "money records"]) expect(AI_TEXT).toContain(said);
});

describe("asking before anything goes to the AI", () => {
  it("answers at once, with no sheet, for someone who already agreed", async () => {
    const { ai, io } = await signedIn({ [AMA]: AI_PERMISSION });
    expect(ai.ask()).toBe(true);
    expect(ai.getState().asking).toBe(false);
    expect(io.hideKeyboard).not.toHaveBeenCalled();
  });

  it("opens the sheet once the keyboard is away, and a yes is kept", async () => {
    const { ai, io, phone } = await signedIn();
    io.hideKeyboard.mockImplementation(() => expect(ai.getState().asking).toBe(false));
    const answer = ai.ask();
    expect(ai.getState().asking).toBe(true);
    expect(io.hideKeyboard).toHaveBeenCalledOnce();
    await ai.give();
    expect(await answer).toBe(true);
    expect(ai.getState()).toMatchObject({ asking: false, permission: "given" });
    expect(phone).toMatchObject({ kept: { [AMA]: AI_PERMISSION }, texts: true });
    expect(ai.ask()).toBe(true);
  });

  it("takes Not now as a no, keeps nothing, and asks again next time", async () => {
    const { ai, phone } = await signedIn();
    const answer = ai.ask();
    ai.notNow();
    expect(await answer).toBe(false);
    expect(phone).toMatchObject({ kept: {}, texts: false });
    expect(ai.getState()).toMatchObject({ asking: false, permission: "needed" });
    void ai.ask();
    expect(ai.getState().asking).toBe(true);
  });

  it("gives everyone who asks while it's open the same answer", async () => {
    const { ai, io } = await signedIn();
    const answers = [ai.ask(), ai.ask()];
    void ai.give();
    expect(await Promise.all(answers)).toEqual([true, true]);
    expect(io.hideKeyboard).toHaveBeenCalledOnce();
  });

  it.each([["signing out", null], ["someone else signing in", KOFI]])("ends in a no on %s", async (_what, next) => {
    const { ai } = await signedIn({ [KOFI]: AI_PERMISSION });
    const answer = ai.ask();
    void ai.follow(next);
    expect(await answer).toBe(false);
    expect(ai.getState().asking).toBe(false);
  });

  it("says no when nobody is signed in", async () => {
    const { ai } = setup();
    expect(await ai.ask()).toBe(false);
    expect(ai.getState().asking).toBe(false);
  });
});

describe("whose answer it is", () => {
  it("doesn't carry over to the next person on this phone", async () => {
    const { ai, phone } = await signedIn({ [AMA]: AI_PERMISSION });
    await ai.follow(KOFI);
    expect(ai.getState()).toMatchObject({ ownerId: KOFI, permission: "needed" });
    expect(phone.texts).toBe(false);
  });

  it("ignores a slow read for someone who has left", async () => {
    const { ai, io } = setup({ [AMA]: AI_PERMISSION });
    let landed!: (kept: string) => void;
    io.read.mockImplementationOnce(() => new Promise((done) => { landed = done; }));
    const first = ai.follow(AMA);
    await ai.follow(KOFI);
    landed(AI_PERMISSION);
    await first;
    expect(ai.getState()).toMatchObject({ ownerId: KOFI, permission: "needed" });
    expect(io.allowTexts.mock.calls).toEqual([[KOFI, false]]);
  });
});

describe("payment texts", () => {
  it("puts right, at the next launch, a yes or a no that didn't reach the logging action", async () => {
    const agreedBefore = await signedIn({ [AMA]: AI_PERMISSION });
    expect(agreedBefore.phone.texts).toBe(true);
    const neverAgreed = await signedIn();
    expect(neverAgreed.phone.texts).toBe(false);
  });

  it("stops for texts too, and asks again before the next message", async () => {
    const { ai, phone } = await signedIn({ [AMA]: AI_PERMISSION });
    expect(await ai.stop()).toBe(true);
    expect(phone).toMatchObject({ kept: {}, texts: false });
    expect(ai.getState().permission).toBe("needed");
    expect(ai.ask()).not.toBe(true);
  });

  it("doesn't claim it stopped when the phone couldn't record that", async () => {
    const { ai, phone } = await signedIn({ [AMA]: AI_PERMISSION });
    phone.broken = true;
    expect(await ai.stop()).toBe(false);
    expect(ai.getState().permission).toBe("given");
    expect(phone.kept).toEqual({ [AMA]: AI_PERMISSION });
  });
});
