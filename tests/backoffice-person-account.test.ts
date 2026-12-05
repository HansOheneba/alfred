import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { FeedbackEmpty } from "@/app/team/feedback/feedback-empty";
import { TeamSkeleton } from "@/app/team/team-skeleton";
import { PersonAccount } from "@/app/team/usage/person-actions";
import { chipLabel } from "@/lib/backoffice/feedback";

const ok = async () => ({ ok: true as const });

describe("feedback status chips and empty lists", () => {
  it("shows a count only when there is something in the list", () => {
    expect(chipLabel("new", 0)).toBe("New");
    expect(chipLabel("seen", 0)).toBe("Seen");
    expect(chipLabel("done", 3)).toBe("Fixed · 3");
  });

  it("gives each empty list its own line", () => {
    const lines = (["new", "seen", "done"] as const).map((status) => renderToStaticMarkup(FeedbackEmpty({ status })));
    expect(lines[0]).toContain("No new feedback");
    expect(lines[1]).toContain("Nothing waiting on a fix");
    expect(lines[2]).toContain("Nothing fixed yet");
  });
});

describe("back office loading", () => {
  it("shows skeleton blocks, not a Loading line, on every tab", () => {
    for (const tab of ["waitlist", "feedback", "usage", "log", "settings"] as const) {
      const html = renderToStaticMarkup(TeamSkeleton({ tab }));
      expect(html).toContain("alfred-pulse");
      expect(html).toMatch(/<p class="sr-only" role="status">Loading…<\/p>/);
    }
  });
});

describe("one person's account in Usage", () => {
  it("shows their email with Delete, and nothing to suspend", () => {
    const html = renderToStaticMarkup(createElement(PersonAccount, { email: "ama@example.com", remove: ok, everyoneHref: "/team/usage" }));
    expect(html).toContain("ama@example.com");
    expect(html).toContain(">Delete<");
    expect(html).not.toMatch(/Suspend/i);
  });
});
