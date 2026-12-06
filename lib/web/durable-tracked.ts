import { z } from "zod";

import type { SupabaseSettings, UserProfile } from "@/lib/config";
import { DURABLE_FRESH_CTE, tryReadDurableBundle, type DurableBundle } from "@/lib/finance/accounting/durable-read";
import { OFFER_WINDOW_DAYS, type OfferRow } from "@/lib/finance/budget-offer";

/** Just what tracked cards need: their first payment, and recent spends in the tracked categories. */
export type DurableTrackedData = { first: string | null; rows: OfferRow[] };

const scope = (alias: string) => `${alias}.owner_id=$1::uuid and ${alias}.definition=$2::text and ${alias}.token=(fresh.publication->>'token')::bigint and ${alias}.epoch=(fresh.publication->>'epoch')::bigint`;

export const DURABLE_TRACKED_SQL = `with ${DURABLE_FRESH_CTE},
 own as materialized (
   select r.date,r.category,r.direction,r.amount_minor from alfred_display.rows r cross join fresh
   where fresh.publication is not null and ${scope("r")} and r.kind='ledger' and r.direction in ('in','out') and r.currency=$3::text
 )
 select case when fresh.publication is null then null else jsonb_build_object(
   'token',fresh.publication->>'token','manifest',fresh.publication->'manifest','data',jsonb_build_object(
     'first',(select min(date) from own),
     'rows',coalesce((select jsonb_agg(jsonb_build_object('date',date,'category',category,'minor',amount_minor) order by date) from own
       where direction='out' and date>=$4::text and date<=$5::text and category=any($6::text[])),'[]'::jsonb)
   )) end as bundle from fresh`;

const shape = z.object({
  first: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  rows: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), category: z.string(), minor: z.number().int() })),
});

const daysBefore = (ymd: string, days: number) => {
  const date = new Date(`${ymd}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

/** Reads from the same fresh display generation as the rest of Home; null when the durable display is off. */
export async function readDurableTracked(settings: SupabaseSettings, profile: UserProfile, today: string, categories: string[]): Promise<DurableBundle<DurableTrackedData> | null> {
  const bundle = await tryReadDurableBundle<unknown>(settings, profile.profileId, DURABLE_TRACKED_SQL, [profile.currency, daysBefore(today, OFFER_WINDOW_DAYS), today, categories]);
  if (!bundle) return null;
  const data = shape.parse(bundle.data);
  return { ...bundle, data: { first: data.first, rows: data.rows.map((row) => ({ ...row, type: "expense" as const, currency: profile.currency })) } };
}
