import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MilestoneCard } from "@/app/chat/milestone-card";

describe("the week card in chat", () => {
  it("draws every day from Monday to Sunday, stamping the days checked in", () => {
    const html = renderToStaticMarkup(createElement(MilestoneCard, { fresh: false, note: { kind: "week", done: ["2026-12-07", "2026-12-08"], title: "2 of 7 days this week", sub: "One more to reach your weekly goal.", chip: null } }));
    const days = [...html.matchAll(/<li( class="([^"]*)")?>.*?<span class="day">(\w+)<\/span><\/li>/g)].map((match) => [match[3], match[2] ?? ""]);
    expect(days).toEqual([["Mon", "done"], ["Tue", "done latest"], ["Wed", ""], ["Thu", ""], ["Fri", ""], ["Sat", ""], ["Sun", ""]]);
    expect(html).toContain("2 of 7 days this week");
  });
});
