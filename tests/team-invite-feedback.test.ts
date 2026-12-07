// Settings' Send invite says what happened, not only when something went wrong.
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invite: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: mocks.refresh }));
vi.mock("@/lib/backoffice/team-action", async (load) => ({ ...await load<typeof import("@/lib/backoffice/team-action")>(), invite: mocks.invite }));

import { invite } from "@/app/team/actions";

describe("sending an invite from Settings", () => {
  it("says the invite was sent", async () => {
    mocks.invite.mockResolvedValueOnce({ ok: true, value: { email: "ama@example.com", emailed: true } });
    expect(await invite("live", "Ama@Example.com")).toEqual({ ok: true, text: "Invite sent to ama@example.com." });
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("says when they're let in but the email didn't go", async () => {
    mocks.invite.mockResolvedValueOnce({ ok: true, value: { email: "ama@example.com", emailed: false } });
    expect(await invite("live", "ama@example.com")).toEqual({ ok: true, text: "ama@example.com is let in, but the invite email didn’t send." });
  });

  it("still shows why it was refused", async () => {
    mocks.invite.mockResolvedValueOnce({ ok: false, reason: "refused", text: "They’re already in." });
    expect(await invite("live", "ama@example.com")).toEqual({ ok: false, text: "They’re already in." });
  });
});
