import { describe, expect, it } from "vitest";

import {
  automationFits, automationStatus, exampleText, FIX_TAPS, fixCards, lastTry, letAiRead, nextSetup, oneUnit, packSetup, passIn, paymentWords, SCREEN, SETUP_TAPS, setupCards, statusWords, unpackSetup, videoLink, whatArrived,
  type LoggedPayment, type ServerSide, type Setup, type SetupEvent,
} from "../apps/mobile/src/lib/automation-view";
import { screenSmsText } from "@/lib/bank/sms-filter";
import { linkPayload } from "@/lib/bank/shortcut-link";

const OWNER = "owner-ama";
const LEFT = Date.parse("2026-12-26T13:00:00Z");
const BEFORE = "2026-12-25T09:00:00.000Z";

const payment: LoggedPayment = { id: "p1", description: "Chop Bar", category: "Food", type: "expense", amount: "45.00", currency: "GHS", loggedAt: "2026-12-26T13:14:00.000Z", paymentMethod: "MoMo" };
const older: LoggedPayment = { ...payment, id: "p0", loggedAt: BEFORE };
const server = (logging: ServerSide["logging"], lastPayment: LoggedPayment | null = null): ServerSide => ({ logging, lastPayment });
const on = { status: "on", lastText: payment.loggedAt, problem: null } as const;
const notLinked = { status: "not_linked", lastText: null } as const;
const phone = { hasKey: true, hasRun: false, lastRun: null, pending: 0, needsAi: 0 };
const ran = (result: "sent" | "skipped" | "waiting" | "empty" | "needs_ai" | "key_rejected", at = LEFT + 1000) => ({ ...phone, hasRun: true, lastRun: { at, result } });

const go = (events: SetupEvent[], from: Setup = { step: "intro" }) => events.reduce(nextSetup, from);
const begun = (path: "one_tap" | "steps", before: string | null = BEFORE): SetupEvent => ({ type: "begun", currency: "GHS", path, before });
const left: SetupEvent = { type: "left", at: LEFT };
const trying = (path: "one_tap" | "steps" = "steps", before: string | null = BEFORE) => go([begun(path, before), left]) as Extract<Setup, { step: "try" | "fix" }>;

describe("setting up automated logging", () => {
  it("goes from the steps to Shortcuts, to trying it, to all set with the payment", () => {
    expect(go([begun("steps")]).step).toBe("steps");
    expect(trying().step).toBe("try");
    expect(nextSetup(trying(), { type: "heard", payment })).toEqual({ step: "done", payment });
  });

  it("can always reach the steps by hand from one tap, and come back", () => {
    const byHand = go([begun("one_tap"), { type: "by_hand" }]);
    expect(byHand.step).toBe("steps");
    expect(nextSetup(byHand, { type: "back" }).step).toBe("one_tap");
    expect(go([begun("steps"), { type: "back" }]).step).toBe("intro");
  });

  it("shows again the steps the person used", () => {
    expect(nextSetup(trying("one_tap"), { type: "steps_again" }).step).toBe("one_tap");
    expect(go([begun("one_tap"), { type: "by_hand" }, left, { type: "steps_again" }]).step).toBe("steps");
  });

  it("picks up where it was after the app closed, only for the same person", () => {
    const kept = packSetup(OWNER, trying());
    expect(unpackSetup(kept, OWNER)).toEqual(trying());
    expect(unpackSetup(kept, "someone-else")).toEqual({ step: "intro" });
    expect(unpackSetup(packSetup(OWNER, { step: "done", payment }), OWNER)).toEqual({ step: "intro" });
  });
});

describe("waiting for the first payment text", () => {
  const soon = LEFT + 5_000;

  it("moves on for a payment logged since setup began, and not for the one from before", () => {
    expect(whatArrived(trying(), server(on, payment), phone, soon)).toEqual({ type: "heard", payment });
    expect(whatArrived(trying(), server(on, older), phone, soon)).toBeNull();
    expect(whatArrived(trying("steps", null), server(on, older), phone, soon)).toEqual({ type: "heard", payment: older });
  });

  it("gives a sent text time to be logged, then moves on without it", () => {
    expect(whatArrived(trying(), server(on, older), ran("sent"), soon)).toBeNull();
    expect(whatArrived(trying(), server(on, older), ran("sent"), LEFT + 60_000)).toEqual({ type: "heard", payment: null });
    expect(whatArrived(trying(), server(on, older), ran("sent", LEFT - 1000), LEFT + 60_000)).toBeNull();
    expect(whatArrived(trying(), server(on, older), ran("skipped"), LEFT + 60_000)).toBeNull();
  });

  it("keeps waiting while the server can't be reached, and starts over if logging was turned off elsewhere", () => {
    expect(whatArrived(trying(), null, phone, soon)).toBeNull();
    const off = whatArrived(trying(), server({ status: "not_set_up" }), phone, soon);
    expect(off && nextSetup(trying(), off)).toEqual({ step: "intro" });
  });

  it("offers the fix when the automation sent no text, until the person goes back to Shortcuts", () => {
    expect(lastTry(trying(), ran("empty"))).toBe("empty");
    const fixing = nextSetup(trying(), { type: "fix" });
    expect(fixing.step).toBe("fix");
    const again = nextSetup(fixing, { type: "left", at: LEFT + 9_000 }) as Extract<Setup, { step: "try" | "fix" }>;
    expect(again.step).toBe("try");
    expect(lastTry(again, ran("empty"))).toBeNull();
  });

  it("knows when a text arrived but wasn't a payment", () => {
    expect(lastTry(trying(), ran("skipped"))).toBe("skipped");
    expect(lastTry(trying(), ran("skipped", LEFT - 1000))).toBeNull();
    expect(lastTry(trying(), null)).toBeNull();
  });

  it("says when a text came through but needs AI, and goes back to waiting once they agree", () => {
    const held = { ...ran("needs_ai"), pending: 1, needsAi: 1 };
    expect(lastTry(trying(), held)).toBe("needs_ai");
    expect(whatArrived(trying(), server(on, older), held, LEFT + 60_000)).toBeNull();
    expect(lastTry(trying(), { ...held, needsAi: 0 })).toBe("waiting");
    expect(whatArrived(trying(), server(on, payment), ran("sent"), soon)).toEqual({ type: "heard", payment });
  });
});

describe("the status page", () => {
  const intro: Setup = { step: "intro" };

  it("is on when texts arrive, off when never set up or only half done", () => {
    expect(automationStatus(server(on, payment), ran("sent"), intro, "GHS")).toEqual({ kind: "on", payment });
    expect(automationStatus(server({ status: "not_set_up" }), phone, intro, "GHS")).toEqual({ kind: "off" });
    expect(automationStatus(server(notLinked), phone, go([begun("steps")]), "GHS")).toEqual({ kind: "off" });
  });

  it("is waiting, not off, after I’ll check later and after a reconnect", () => {
    expect(automationStatus(server(notLinked), phone, trying(), "GHS")).toEqual({ kind: "waiting" });
    expect(automationStatus(server(notLinked), ran("waiting"), intro, "GHS")).toEqual({ kind: "waiting" });
  });

  it("names the fix each problem needs", () => {
    expect(automationStatus(server({ ...on, problem: "no_text" }), null, intro, "GHS")).toEqual({ kind: "problem", fix: "shortcuts" });
    expect(automationStatus(server(on), ran("empty"), intro, "GHS")).toEqual({ kind: "problem", fix: "shortcuts" });
    expect(automationStatus(server(on), ran("key_rejected"), intro, "GHS")).toEqual({ kind: "problem", fix: "reconnect" });
    expect(automationStatus(server(on), { ...ran("sent"), hasKey: false, lastRun: null }, intro, "GHS")).toEqual({ kind: "problem", fix: "reconnect" });
    expect(automationStatus(server({ ...on, problem: "old_key" }), null, intro, "GHS")).toEqual({ kind: "problem", fix: "again" });
  });

  it("stays on when only an older shortcut on the phone is failing", () => {
    expect(automationStatus(server({ ...on, problem: "old_key" }, payment), ran("sent"), intro, "GHS")).toEqual({ kind: "on", payment });
  });

  it("shows texts waiting for AI as their own state, not a fault", () => {
    const held = (texts: number) => ({ ...ran("needs_ai"), pending: texts, needsAi: texts });
    const one = automationStatus(server(on, payment), held(1), intro, "GHS");
    expect(one).toEqual({ kind: "needs_ai", texts: 1 });
    expect(statusWords(one, new Date())).toEqual({ picture: "on", title: "1 text is waiting", line: "Alfred needs AI to read it" });
    expect(letAiRead(1)).toBe("Let AI read it");
    const three = automationStatus(server(on, payment), held(3), intro, "GHS");
    expect(statusWords(three, new Date())).toEqual({ picture: "on", title: "3 texts are waiting", line: "Alfred needs AI to read them" });
    expect(letAiRead(3)).toBe("Let AI read them");
    expect(automationStatus(server(on, payment), held(0), intro, "GHS")).toEqual({ kind: "on", payment });
    // A text the server turned back still shows the phone's key works.
    expect(automationStatus(server({ ...on, problem: "old_key" }, payment), held(1), intro, "GHS")).toEqual({ kind: "needs_ai", texts: 1 });
  });

  it("puts a real fault, or logging that's off, ahead of texts waiting for AI", () => {
    const waiting = { pending: 2, needsAi: 2 };
    expect(automationStatus(server(on), { ...ran("key_rejected"), ...waiting }, intro, "GHS")).toEqual({ kind: "problem", fix: "reconnect" });
    expect(automationStatus(server(on), { ...ran("empty"), ...waiting }, intro, "GHS")).toEqual({ kind: "problem", fix: "shortcuts" });
    expect(automationStatus(server({ status: "not_set_up" }), { ...ran("needs_ai"), ...waiting }, intro, "GHS")).toEqual({ kind: "off" });
  });

  it("says it isn't ready for other currencies, and still lets someone turn it off", () => {
    const off = automationStatus(server({ status: "not_set_up" }), phone, intro, "NGN");
    expect(off).toEqual({ kind: "unfit", on: false });
    expect(statusWords(off, new Date())).toMatchObject({ picture: "off", line: "For now, Alfred can only read payment texts from Ghana." });
    expect(automationStatus(server(on, payment), ran("sent"), intro, "USD")).toEqual({ kind: "unfit", on: true });
  });

  it("says when the last payment came, in the phone's own time", () => {
    const line = (now: string, timeZone = "Africa/Accra") => statusWords({ kind: "on", payment }, new Date(now), timeZone).line;
    expect(line("2026-12-26T18:00:00Z")).toBe("Last payment today, 1:14 PM");
    expect(line("2026-12-27T08:00:00Z")).toBe("Last payment yesterday, 1:14 PM");
    expect(line("2026-12-29T08:00:00Z")).toBe("Last payment Sat 26 Dec, 1:14 PM");
    expect(line("2026-12-26T18:00:00Z", "Asia/Tokyo")).toBe("Last payment yesterday, 10:14 PM");
  });
});

it("offers logging only for the currencies the text filter reads", () => {
  for (const currency of ["GHS", "NGN", "KES", "USD", "GBP"]) {
    const text = `Payment made for ${currency} 45.00 to CHOP BAR Current Balance: ${currency} 312.40. Transaction ID: 52100000101.`;
    expect([currency, automationFits(currency)]).toEqual([currency, screenSmsText(text).kind === "payment"]);
  }
});

describe("the words", () => {
  it("shows an example Alfred would log", () => {
    expect(screenSmsText(exampleText("GHS")).kind).toBe("payment");
  });

  it("shows where to pick the message right before the finished shortcut", () => {
    for (const taps of [SETUP_TAPS, FIX_TAPS]) expect(taps.slice(-2).map(({ screen }) => screen)).toEqual(["pick", "done"]);
  });

  it("never starts a second shortcut after the first was opened", () => {
    const opened = go([begun("steps"), { type: "opened" }]);
    expect(opened).toMatchObject({ step: "steps", opened: true });
    expect(unpackSetup(packSetup(OWNER, opened), OWNER)).toEqual(opened);
    expect(go([{ type: "steps_again" }], trying())).toMatchObject({ step: "steps", opened: true });
  });

  it("types the person's own currency", () => {
    expect(setupCards("NGN")[1]).toMatchObject({ picture: { typed: "NGN" }, title: "Message contains NGN" });
    expect(JSON.stringify(setupCards("NGN"))).not.toContain("GHS");
    expect(oneUnit("GHS")).toBe("GH₵1");
    expect(oneUnit("NGN")).toBe("NGN 1");
  });

  it("asks for Run Immediately only where the iPhone has it", () => {
    expect(JSON.stringify(setupCards("GHS"))).toContain("Run Immediately");
    expect(JSON.stringify(fixCards)).toContain("Run Immediately");
    expect(JSON.stringify([...SETUP_TAPS, ...FIX_TAPS])).not.toContain("Run Immediately");
  });

  it("ends on the finished shortcut, with every ring inside its picture", () => {
    for (const taps of [SETUP_TAPS, FIX_TAPS]) {
      expect(taps.at(-1)?.screen).toBe("done");
      for (const { spot: [x, y, width, height] } of taps) {
        expect(x + width).toBeLessThanOrEqual(SCREEN.width);
        expect(y + height).toBeLessThanOrEqual(SCREEN.height);
      }
    }
  });

  it("shows a payment with and without the account it came from", () => {
    expect(paymentWords(payment, "Africa/Accra")).toMatchObject({ title: "Chop Bar", amount: "GHS 45.00", signedAmount: "−GHS 45.00", detail: "Food · MoMo · 1:14 PM", from: "MoMo text · 1:14 PM" });
    expect(paymentWords({ ...payment, paymentMethod: undefined }, "Africa/Accra")).toMatchObject({ detail: "Food · 1:14 PM", from: "Payment text · 1:14 PM" });
  });
});

it("reads staging's pass from the server's own payload", () => {
  const account = "0123456789abcdef";
  expect(passIn(linkPayload({ key: "made-up-key", pass: "made-up-pass", account }))).toBe("made-up-pass");
  expect(passIn(linkPayload({ key: "made-up-key", account }))).toBeUndefined();
  expect(passIn(undefined)).toBeUndefined();
});

it("offers a video only for a real address", () => {
  expect(videoLink("https://example.com/how.mp4")).toBe("https://example.com/how.mp4");
  expect(videoLink("")).toBeNull();
  expect(videoLink(undefined)).toBeNull();
});
