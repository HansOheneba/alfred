import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_HOST, APP_URL, type SupabaseSettings } from "@/lib/config";
import { getDatabaseSettings } from "@/lib/env";
import { bucketAt, feedbackBucket, type FeedbackBucket } from "@/lib/feedback/storage";
import { STAGING_APP_URL, type DataSource } from "@/lib/backoffice/source";

export * from "@/lib/backoffice/source";

/**
 * The back office reads and changes either database: live (this deployment's own,
 * from today's variables) or staging (its own password and service key). Who is on
 * the team, and the team log, always come from live.
 */
export type Source = {
  name: DataSource;
  settings: SupabaseSettings;
  /** Where invite emails send people to create their account. */
  appUrl: string;
  /** Screenshots for this database's feedback; null when there's no key for it. */
  storage: () => FeedbackBucket | null;
};

type Env = Record<string, string | undefined>;
const read = (env: Env, name: string) => env[name]?.trim() ?? "";

/** Staging needs both of its own variables; without them there is no staging, never live in its place. */
function stagingSource(env: Env): Source | null {
  const password = read(env, "STAGING_SUPABASE_DB_PASSWORD");
  const serviceRole = read(env, "STAGING_SUPABASE_SERVICE_ROLE_KEY");
  if (!password || !serviceRole) return null;
  return {
    name: "staging",
    settings: { projectRef: ALFRED_STAGING_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: `postgres.${ALFRED_STAGING_PROJECT_REF}`, database: "postgres", password },
    appUrl: STAGING_APP_URL,
    storage: () => bucketAt(`https://${ALFRED_STAGING_PROJECT_REF}.supabase.co`, serviceRole),
  };
}

export const SOURCES: Record<DataSource, (env?: Env) => Source | null> = {
  live: () => ({ name: "live", settings: getDatabaseSettings(), appUrl: APP_URL, storage: feedbackBucket }),
  staging: (env = process.env) => stagingSource(env),
};

/** The databases there is something to pick between: live, and staging when it is set up. */
export const availableSources = (env: Env = process.env): DataSource[] => (stagingSource(env) ? ["live", "staging"] : ["live"]);

/** The source a page asked for in ?source=, falling back to live when staging isn't set up. */
export function pageSource(value: unknown, env: Env = process.env): DataSource {
  return value === "staging" && availableSources(env).includes("staging") ? "staging" : "live";
}
