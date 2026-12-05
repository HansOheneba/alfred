import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { FeedbackEmpty } from "@/app/team/feedback/feedback-empty";
import { TeamSkeleton } from "@/app/team/team-skeleton";
import { PersonAccount } from "@/app/team/usage/person-actions";
import { chipLabel } from "@/lib/backoffice/feedback";
import { SUSPEND, UNSUSPEND } from "@/lib/backoffice/team-action";
import { logEntry, sentence, storedLog, type TeamLogRow } from "@/lib/backoffice/team-log";
import { PERSON } from "@/lib/backoffice/usage";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

const AMA = "00000000-0000-4000-8000-0000000000c1";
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
  const render = (suspended: boolean) => renderToStaticMarkup(
    createElement(PersonAccount, { email: "ama@example.com", suspended, suspend: ok, unsuspend: ok, remove: ok, everyoneHref: "/team/usage" }),
  );

  it("shows their email with Suspend and Delete", () => {
    const html = render(false);
    expect(html).toContain("ama@example.com");
    expect(html).toContain(">Suspend<");
    expect(html).toContain(">Delete<");
    expect(html).not.toContain("Suspended");
  });

  it("marks a suspended account and offers to turn it back on", () => {
    const html = render(true);
    expect(html).toContain("Suspended");
    expect(html).toContain(">Turn back on<");
    expect(html).not.toContain(">Suspend<");
  });

  it("logs suspending and turning back on in plain words", () => {
    for (const kind of ["suspended_account", "unsuspended_account"] as const) {
      const stored = storedLog({ kind, email: "ama@example.com" });
      const row: TeamLogRow = { id: "1", actor_id: AMA, actor_name: "Pyro", kind: stored.kind, subject: stored.subject, detail: stored.detail, created_at: new Date() };
      expect(logEntry(row)).toMatchObject({ kind, email: "ama@example.com" });
    }
    expect(sentence({ kind: "suspended_account", email: "ama@example.com" })).toBe("suspended the account for ama@example.com");
    expect(sentence({ kind: "unsuspended_account", email: "ama@example.com" })).toBe("turned the account for ama@example.com back on");
  });
});

describe.skipIf(!hasPglite)("suspending on an ephemeral PostgreSQL", () => {
  let db: Database;
  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, AMA, "ama@example.com", "Ama");
    await db.query("insert into auth.sessions (user_id) values ($1), ($1)", [AMA]);
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  const suspended = async () => (await db.query<{ suspended: boolean }>(PERSON, [AMA, "-infinity"])).rows[0].suspended;

  it("signs them out everywhere and shows them as suspended, keeping their data", async () => {
    expect(await suspended()).toBe(false);
    await db.query(SUSPEND, [AMA]);
    expect(await suspended()).toBe(true);
    expect((await db.query("select 1 from auth.sessions where user_id = $1", [AMA])).rows).toHaveLength(0);
    expect((await db.query("select 1 from public.profiles where id = $1", [AMA])).rows).toHaveLength(1);
  });

  it("lets them back in when turned back on", async () => {
    await db.query(UNSUSPEND, [AMA]);
    expect(await suspended()).toBe(false);
  });

  it("takes the new lines in the team log", async () => {
    await db.exec(`insert into public.team_members (profile_id) values ('${AMA}') on conflict do nothing`);
    for (const kind of ["suspended_account", "unsuspended_account"]) {
      await db.query("insert into public.team_log (actor_id, kind, subject) values ($1, $2, 'ama@example.com')", [AMA, kind]);
    }
  });
});
