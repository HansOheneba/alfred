import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ gate: vi.fn() }));
vi.mock("@/lib/waitlist/team-gate", () => ({ teamGate: mocks.gate }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

import { notificationText, Preview } from "@/app/team/announcements/preview";
import { previewEmail } from "@/app/team/actions";
import { updatesText, WHATS_NEW_TITLE, type Update } from "@/lib/whats-new";

// Synthetic posts; nothing here is sent anywhere.
const UPDATES: Update[] = [
  { icon: "chat", heading: "Automated logging", line: "Payment texts log themselves on iPhone." },
  { icon: "budgets", heading: "Budget alerts", line: "" },
];
const never = vi.fn(async () => ({ ok: false as const }));

describe("the preview before sending", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("shows the chat card as people get it, with nothing in it that can be pressed", () => {
    const html = renderToStaticMarkup(createElement(Preview, { draft: { title: WHATS_NEW_TITLE, body: updatesText(UPDATES), updates: UPDATES }, email: never }));
    expect(html).toContain('aria-label="Preview"');
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Chat<\/button>/);
    expect(html).toMatch(/class="team-previewStage" inert=""/);
    expect(html).toContain("<h2>What’s new in Alfred</h2>");
    expect(html).toContain("<p>2 updates</p>");
    expect(html).toContain("<strong>Automated logging</strong><span>Payment texts log themselves on iPhone.</span>");
    expect(html).toContain(">Got it</button>");
    expect(never).not.toHaveBeenCalled();
  });

  it("says in the notification the message, or a What's new's headings", () => {
    expect(notificationText({ title: "Back soon", body: "We're down for an hour tonight." })).toBe("We're down for an hour tonight.");
    expect(notificationText({ title: WHATS_NEW_TITLE, body: updatesText(UPDATES), updates: UPDATES })).toBe("Automated logging · Budget alerts");
  });

  it("draws the email only for the team, the same email that's sent, with a stop link that goes nowhere", async () => {
    mocks.gate.mockResolvedValue({ kind: "member", memberId: "00000000-0000-4000-8000-0000000000b1" });
    const result = await previewEmail({ title: WHATS_NEW_TITLE, body: updatesText(UPDATES), updates: UPDATES });
    expect(result.ok).toBe(true);
    const html = result.ok ? result.html : "";
    expect(html).toContain("What’s new in Alfred");
    expect(html).toContain("<strong>Automated logging</strong>");
    expect(html).toContain("Payment texts log themselves on iPhone.");
    expect(html).toMatch(/href="#"[^>]*>Stop these emails/);

    mocks.gate.mockResolvedValue({ kind: "not_member" });
    expect(await previewEmail({ title: "T", body: "B" })).toEqual({ ok: false });
    mocks.gate.mockRejectedValue(new Error("no session"));
    expect(await previewEmail({ title: "T", body: "B" })).toEqual({ ok: false });
  });

  it("draws a half-written draft, and refuses one too long to send", async () => {
    mocks.gate.mockResolvedValue({ kind: "member", memberId: "00000000-0000-4000-8000-0000000000b1" });
    expect((await previewEmail({ title: "", body: "" })).ok).toBe(true);
    expect(await previewEmail({ title: "x".repeat(500), body: "" })).toEqual({ ok: false });
    expect(await previewEmail("nope")).toEqual({ ok: false });
  });
});
