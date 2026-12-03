import type { SupabaseSettings } from "@/lib/config";
import type { FeedbackBucket } from "@/lib/feedback/storage";
import type { FeedbackKind } from "@/lib/feedback/send";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { shortDevice, type FeedbackItem, type FeedbackNote, type FeedbackStatus } from "@/lib/backoffice/feedback";
import { logEntry, type TeamLogEntry, type TeamLogRow } from "@/lib/backoffice/team-log";
import { WAITLIST_ROWS, waitlistEntry, type WaitlistEntry, type WaitlistRow } from "@/lib/backoffice/waitlist";

/**
 * What the Waitlist, Feedback and Log tabs read. Only the server calls these, after the team gate.
 * Waitlist and feedback come from the chosen database; the team and its log always come from live.
 */

export async function loadWaitlist(settings: SupabaseSettings): Promise<WaitlistEntry[]> {
  return (await query<WaitlistRow>(settings, WAITLIST_ROWS)).map(waitlistEntry);
}

type FeedbackRow = {
  id: string; kind: FeedbackKind | null; body: string; status: FeedbackStatus; created_at: Date; screenshots: string[];
  user_agent: string | null; name: string | null; email: string | null;
};

const FEEDBACK_COLUMNS = `f.id::text, f.kind, f.body, f.status, f.created_at, f.screenshots, f.user_agent, p.preferred_name as name, u.email
  from public.feedback f
  join public.profiles p on p.id = f.owner_id
  left join auth.users u on u.id = f.owner_id`;

export const FEEDBACK_LIST = `select ${FEEDBACK_COLUMNS} where f.status = $1 order by f.created_at desc limit 200`;
export const FEEDBACK_ONE = `select ${FEEDBACK_COLUMNS} where f.id = $1::uuid`;
export const FEEDBACK_COUNTS = "select status, count(*)::int as count from public.feedback group by status";
/** Authors are live team members, named from the live team list, so staging notes read the same. */
export const FEEDBACK_NOTES = `select id::text, author_id::text, body, created_at
  from public.feedback_notes where feedback_id = $1::uuid order by created_at`;

const item = (row: FeedbackRow): FeedbackItem => ({
  id: row.id, kind: row.kind, body: row.body, status: row.status, createdAt: row.created_at.toISOString(),
  senderName: row.name?.trim() || row.email || "Someone", senderEmail: row.email, device: shortDevice(row.user_agent), screenshots: row.screenshots,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FeedbackPage = {
  counts: Record<FeedbackStatus, number>;
  items: FeedbackItem[];
  selected: (FeedbackItem & { notes: FeedbackNote[]; screenshotUrls: (string | null)[] }) | null;
};

export async function loadFeedback(
  settings: SupabaseSettings, storage: () => FeedbackBucket | null, team: TeamMemberName[], status: FeedbackStatus, selectedId: string | null,
): Promise<FeedbackPage> {
  const [counts, rows] = await Promise.all([
    query<{ status: FeedbackStatus; count: number }>(settings, FEEDBACK_COUNTS),
    query<FeedbackRow>(settings, FEEDBACK_LIST, [status]),
  ]);
  const items = rows.map(item);
  const chosen = selectedId && UUID.test(selectedId)
    ? items.find((entry) => entry.id === selectedId) ?? (await query<FeedbackRow>(settings, FEEDBACK_ONE, [selectedId])).map(item)[0] ?? null
    : items[0] ?? null;
  const notes = chosen ? await query<{ id: string; author_id: string; body: string; created_at: Date }>(settings, FEEDBACK_NOTES, [chosen.id]) : [];
  const nameOf = (authorId: string) => team.find((member) => member.id === authorId)?.name ?? "Teammate";
  return {
    counts: { new: 0, seen: 0, done: 0, ...Object.fromEntries(counts.map((row) => [row.status, row.count])) },
    items,
    selected: chosen && {
      ...chosen,
      notes: notes.map((note) => ({ id: note.id, authorName: nameOf(note.author_id), body: note.body, createdAt: note.created_at.toISOString() })),
      screenshotUrls: await signedScreenshots(storage, chosen.screenshots),
    },
  };
}

/** Links that open each screenshot for five minutes; null where one can't be made, so a blank tile shows instead. */
async function signedScreenshots(storage: () => FeedbackBucket | null, paths: string[]): Promise<(string | null)[]> {
  if (!paths.length) return [];
  const bucket = storage();
  if (!bucket) return paths.map(() => null);
  try {
    const { data, error } = await bucket.createSignedUrls(paths, 300);
    if (error) throw error;
    return paths.map((path) => data?.find((entry) => entry.path === path)?.signedUrl ?? null);
  } catch (error) {
    logError("team_feedback_screenshots", error);
    return paths.map(() => null);
  }
}

export type TeamMemberName = { id: string; name: string };

export const TEAM_MEMBERS = `select m.profile_id::text as id, p.preferred_name as name
  from public.team_members m join public.profiles p on p.id = m.profile_id order by m.added_at`;
export const TEAM_LOG = `select l.id::text, l.actor_id::text, p.preferred_name as actor_name, l.kind, l.subject, l.detail, l.created_at
  from public.team_log l join public.profiles p on p.id = l.actor_id
  where ($1::uuid is null or l.actor_id = $1::uuid)
  order by l.created_at desc limit 300`;

export async function loadTeam(live: SupabaseSettings): Promise<TeamMemberName[]> {
  return (await query<{ id: string; name: string | null }>(live, TEAM_MEMBERS)).map((row) => ({ id: row.id, name: row.name?.trim() || "Teammate" }));
}

export async function loadTeamLog(live: SupabaseSettings, who: string | null): Promise<{ members: TeamMemberName[]; entries: TeamLogEntry[] }> {
  const actor = who && UUID.test(who) ? who : null;
  const [members, rows] = await Promise.all([loadTeam(live), query<TeamLogRow>(live, TEAM_LOG, [actor])]);
  return { members, entries: rows.flatMap((row) => logEntry(row) ?? []) };
}
