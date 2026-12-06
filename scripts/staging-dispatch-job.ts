import { getDatabaseSettings } from "@/lib/env";
import { query } from "@/lib/supabase/connection";

// Staging only: the deploy workflow runs this against the staging database so
// the notification dispatcher is called every two minutes, the way the live
// scheduler calls it. Running it again replaces the job, so it always carries
// the current secret and Vercel pass.
const JOB = "alfred-staging-dispatch";

async function main(): Promise<void> {
  const url = process.env.DISPATCH_URL ?? "";
  const secret = process.env.CRON_SECRET ?? "";
  const pass = process.env.VERCEL_PASS ?? "";
  if (!url.startsWith("https://app.alfred-staging.") || !secret || !pass) throw new Error("Staging dispatch job needs its staging URL, secret and pass.");
  const settings = getDatabaseSettings();
  if (settings.projectRef !== "ernvtfhwxttnrqfgxsnc") throw new Error("This only runs against the staging database.");
  await query(settings, "create extension if not exists pg_cron");
  await query(settings, "create extension if not exists pg_net with schema extensions");
  await query(
    settings,
    `select cron.schedule($1, '*/2 * * * *', format(
      $cmd$select net.http_post(url := %L, body := '{}'::jsonb, headers := jsonb_build_object('Authorization', %L, 'x-vercel-protection-bypass', %L, 'Content-Type', 'application/json'), timeout_milliseconds := 60000)$cmd$,
      $2::text, 'Bearer ' || $3::text, $4::text))`,
    [JOB, url, secret, pass],
  );
  console.log(`scheduled ${JOB} on ${settings.projectRef}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Scheduling failed.");
  process.exitCode = 1;
});
