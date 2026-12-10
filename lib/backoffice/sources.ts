import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_HOST, APP_URL, type SupabaseSettings } from "@/lib/config";
import { getDatabaseSettings } from "@/lib/env";
import { bucketAt, feedbackBucket, type FeedbackBucket } from "@/lib/feedback/storage";
import { STAGING_APP_URL, type DataSource } from "@/lib/backoffice/source";

export * from "@/lib/backoffice/source";

export type Source = {
  name: DataSource;
  settings: SupabaseSettings;
  appUrl: string;
  storage: () => FeedbackBucket | null;
};

type Env = Record<string, string | undefined>;
const read = (env: Env, name: string) => env[name]?.trim() ?? "";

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

export const availableSources = (env: Env = process.env): DataSource[] => (stagingSource(env) ? ["live", "staging"] : ["live"]);

export function pageSource(value: unknown, env: Env = process.env): DataSource {
  return value === "staging" && availableSources(env).includes("staging") ? "staging" : "live";
}
