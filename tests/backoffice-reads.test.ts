import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { ALFRED_STAGING_PROJECT_REF } from "@/lib/config";
import { FEEDBACK_COUNTS, FEEDBACK_LIST, FEEDBACK_NOTES, loadFeedback, loadWaitlist } from "@/lib/backoffice/reads";
import { SOURCES } from "@/lib/backoffice/sources";

const PYRO = "00000000-0000-4000-8000-0000000000b1";
const ITEM = "00000000-0000-4000-8000-0000000000c1";

describe("reading staging", () => {
  const staging = SOURCES.staging({ STAGING_SUPABASE_DB_PASSWORD: "pw", STAGING_SUPABASE_SERVICE_ROLE_KEY: "key" })!;

  beforeEach(() => {
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_settings: unknown, sql: string) => {
      if (sql === FEEDBACK_COUNTS) return [{ status: "new", count: 1 }];
      if (sql === FEEDBACK_LIST) return [{ id: ITEM, kind: "idea", body: "Hi", status: "new", created_at: new Date("2026-12-03T08:00:00Z"), screenshots: [], user_agent: null, name: "Ama", email: "ama@example.com" }];
      if (sql === FEEDBACK_NOTES) return [{ id: "n1", author_id: PYRO, body: "On it", created_at: new Date("2026-12-03T09:00:00Z") }];
      return [];
    });
  });

  it("reads only the staging database, and names note authors from the live team", async () => {
    const page = await loadFeedback(staging.settings, () => null, [{ id: PYRO, name: "Pyro" }], "new", null);
    await loadWaitlist(staging.settings);
    expect(mocks.query.mock.calls.length).toBeGreaterThan(0);
    for (const [settings] of mocks.query.mock.calls) expect(settings).toMatchObject({ projectRef: ALFRED_STAGING_PROJECT_REF });
    expect(page.selected?.notes).toEqual([{ id: "n1", authorName: "Pyro", body: "On it", createdAt: "2026-12-03T09:00:00.000Z" }]);
  });
});
