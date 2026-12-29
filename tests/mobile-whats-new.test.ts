import { describe, expect, it } from "vitest";

import { UPDATE_ICONS } from "@/lib/whats-new";

import { postDate, readPosts, updateSymbol } from "../apps/mobile/src/lib/whats-new";

describe("What's new in the app", () => {
  it("has a picture for every icon the team can choose, and one for an icon it doesn't know", () => {
    expect(UPDATE_ICONS.filter((icon) => icon !== "sparkle" && updateSymbol(icon) === updateSymbol("sparkle"))).toEqual([]);
    expect(updateSymbol("rocket")).toBe(updateSymbol("sparkle"));
  });

  it("skips a post with nothing in it, and can tell no news from a bad answer", () => {
    const post = { id: "1", postedAt: "2026-12-28T09:00:00Z", updates: [{ icon: "bell", heading: "Turn check-ins off", line: "" }] };
    expect(readPosts({ ok: true, posts: [post, { ...post, id: "2", updates: [] }] })).toEqual([post]);
    expect(readPosts({ ok: true, posts: [] })).toEqual([]);
    expect(readPosts({ ok: false })).toBeNull();
  });

  it("adds the year only to an older year's post", () => {
    const now = new Date(2026, 11, 29);
    expect(postDate("2026-12-07T12:00:00Z", now)).toBe("7 Dec");
    expect(postDate("2025-12-07T12:00:00Z", now)).toBe("7 Dec 2025");
  });
});
