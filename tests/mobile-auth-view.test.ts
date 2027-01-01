import { describe, expect, it } from "vitest";

import { EMAIL_OTP_LENGTH } from "@/lib/auth/email-otp";

import { PASSWORD_RULES as SERVER_RULES, passwordProblem as serverProblem } from "@/lib/auth/password-rules";
import { CODE_LENGTH, codeProblem, nextCode, nextFlow, PASSWORD_RULES, passwordProblem, PROVIDERS, saveProblem, sessionIn, signInProblem, START, wordsFor, type Flow, type FlowEvent, type Problem } from "../apps/mobile/src/lib/auth-view";

const EMAIL = "ama.mensah@example.com";
const after = (...events: FlowEvent[]): Flow => events.reduce(nextFlow, START);
const sent = (to: "create" | "return" | "forgot"): FlowEvent[] => [{ type: "go", to }, { type: "email", email: EMAIL }, { type: "send", sending: "code" }, { type: "code-sent" }];

describe("signing in to the app", () => {
  it("opens on the page for people who already have an account", () => {
    expect(START.step).toEqual({ at: "return" });
  });

  it("asks for the code after sending it, and Back returns to the page it came from with the email kept", () => {
    for (const from of ["create", "return", "forgot"] as const) {
      const waiting = after(...sent(from));
      expect(waiting).toMatchObject({ step: { at: "code", for: from, resend: "ready" }, sending: null, problem: null });
      expect(nextFlow(waiting, { type: "back" })).toMatchObject({ step: { at: from }, email: EMAIL });
    }
    expect(after({ type: "go", to: "forgot" }, { type: "back" }).step).toEqual({ at: "password" });
  });

  it("starts the boxes again for a new code and makes the person wait before another", () => {
    const again = after(...sent("return"), { type: "stopped", problem: "wrong-code" }, { type: "send", sending: "resend" }, { type: "code-sent" });
    expect(again).toMatchObject({ step: { at: "code", round: 2, resend: "waiting" }, problem: null });
    expect(nextFlow(again, { type: "resend-ready" }).step).toMatchObject({ round: 2, resend: "ready" });
  });

  it("ignores taps and typing while something is being sent", () => {
    const sending = after({ type: "email", email: EMAIL }, { type: "send", sending: "code" });
    for (const event of [{ type: "go", to: "create" }, { type: "back" }, { type: "email", email: "x" }, { type: "edited" }] as const) expect(nextFlow(sending, event)).toBe(sending);
  });

  it("clears what went wrong once the person changes something or moves on", () => {
    const wrong = after({ type: "go", to: "password" }, { type: "stopped", problem: "wrong-password" });
    for (const event of [{ type: "edited" }, { type: "email", email: EMAIL }, { type: "go", to: "return" }] as const) expect(nextFlow(wrong, event).problem).toBeNull();
  });

  it("asks someone who forgot their password for a new one, and for a new code if they took too long", () => {
    const fresh = after(...sent("forgot"), { type: "send", sending: "sign-in" }, { type: "code-accepted" });
    expect(fresh).toMatchObject({ step: { at: "new-password" }, sending: null });
    expect(nextFlow(fresh, { type: "stopped", problem: "too-slow" })).toMatchObject({ step: { at: "forgot" }, problem: "too-slow", email: EMAIL });
  });

  it("offers neither Google nor Apple yet, and never Google alone", () => {
    expect(PROVIDERS).toEqual([]);
    expect(PROVIDERS.includes("google") && !PROVIDERS.includes("apple")).toBe(false);
  });
});

describe("the code boxes", () => {
  it("hold as many digits as the server sends", () => {
    expect(CODE_LENGTH).toBe(EMAIL_OTP_LENGTH);
  });

  it("take typing, a suggested code and messy pastes", () => {
    expect(nextCode("48", "481", false)).toBe("481");
    expect(nextCode("", "481902", false)).toBe("481902");
    expect(nextCode("", " 481 902 ", false)).toBe("481902");
    expect(nextCode("48", "48481902", false)).toBe("481902");
    expect(nextCode("", "Your code is 481902. It lasts 60 minutes.", false)).toBe("481902");
    expect(nextCode("4", "4a", false)).toBe("4");
  });

  it("start again when a digit follows a refused code, but keep a full one otherwise", () => {
    expect(nextCode("481902", "4819027", true)).toBe("7");
    expect(nextCode("481902", "48190", true)).toBe("48190");
    expect(nextCode("481902", "4819027", false)).toBe("481902");
  });
});

describe("what went wrong", () => {
  it("treats closed sign-up as news, not an error", () => {
    expect(codeProblem("sign-up", 403, { ok: false })).toBe("closed");
    expect(wordsFor("closed")).toMatchObject({ kind: "card", title: "Alfred is invite-only for now" });
  });

  it("reads the code request's answer", () => {
    expect(codeProblem("sign-in", 200, { ok: true })).toBeNull();
    expect(codeProblem("sign-in", 429, {})).toBe("too-many");
    expect(codeProblem("sign-in", 403, {})).toBe("not-sent");
    expect(codeProblem("sign-up", 400, {})).toBe("not-sent");
    expect(codeProblem("sign-in", 200, {})).toBe("not-sent");
  });

  it("tells no connection, a wrong answer, too many tries and a broken server apart", () => {
    expect(signInProblem(null, "wrong-code")).toBeNull();
    expect(signInProblem({ status: 0 }, "wrong-code")).toBe("offline");
    expect(signInProblem({ status: 403 }, "wrong-code")).toBe("wrong-code");
    expect(signInProblem({ status: 400 }, "wrong-password")).toBe("wrong-password");
    expect(signInProblem({ status: 429 }, "wrong-password")).toBe("too-many");
    expect(signInProblem({ status: 503 }, "wrong-password")).toBe("not-signed-in");
    expect(signInProblem({}, "wrong-password")).toBe("not-signed-in");
  });

  it("says plainly when the server can't change a password from the app yet", () => {
    expect(saveProblem(200, { ok: true, step: "saved" })).toBeNull();
    expect(saveProblem(200, { ok: true, step: "code" })).toBe("too-slow");
    expect(saveProblem(403, { ok: false })).toBe("cannot-save");
    expect(saveProblem(500, {})).toBe("not-saved");
  });

  it("never says whether an email has an account", () => {
    const all: Problem[] = ["offline", "closed", "bad-email", "wrong-code", "no-password", "wrong-password", "weak-password", "long-password", "too-many", "too-slow", "not-sent", "not-signed-in", "not-saved", "cannot-save", "provider"];
    for (const problem of all) expect(JSON.stringify(wordsFor(problem))).not.toMatch(/account|registered|exist|\u2014/i);
  });

  it("holds a new password to what the server takes", () => {
    expect(passwordProblem("Ab1-")).toBe("weak-password");
    expect(passwordProblem("Mango-tree-42")).toBeNull();
    for (const password of ["", "Ab1-", "mango-tree-42", "MANGO-TREE-42", "Mango-tree", "Mangotree42", "Mango tree 42", "Mango-tree-42", "é".repeat(40)]) {
      expect(PASSWORD_RULES.map((rule) => [rule.text, rule.met(password)])).toEqual(SERVER_RULES.map((rule) => [rule.text, rule.met(password)]));
      expect(passwordProblem(password) === null).toBe(serverProblem(password) === null);
    }
    expect(passwordProblem("é".repeat(40))).toBe("long-password");
  });

  it("finds a session only in a full return address", () => {
    expect(sessionIn("alfred://sign-in#access_token=a&refresh_token=b&token_type=bearer")).toEqual({ access_token: "a", refresh_token: "b" });
    expect(sessionIn("alfred://sign-in#error=access_denied")).toBeNull();
    expect(sessionIn("alfred://sign-in")).toBeNull();
  });
});
