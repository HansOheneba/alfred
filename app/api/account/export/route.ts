import { buildDataExport, databaseRows } from "@/lib/accounts/export-data";
import { paymentsCsv } from "@/lib/accounts/payments-csv";
import { feedbackBucket } from "@/lib/feedback/storage";
import { logError } from "@/lib/log";
import { fail, requireOwner } from "@/lib/web/api";

/** Settings · "Download my data": everything Alfred keeps about the person, as a zip of spreadsheets. */
export async function GET(): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const ownerId = owner.profile.profileId;
  const bucket = feedbackBucket();
  try {
    const bytes = await buildDataExport({
      rows: databaseRows(owner.settings.supabase, ownerId),
      payments: () => paymentsCsv(owner.store, ownerId),
      screenshot: bucket
        ? async (path) => {
            // Only the person's own folder, whatever the row says.
            if (!path.startsWith(`${ownerId}/`)) return null;
            const { data } = await bucket.download(path);
            return data ? new Uint8Array(await data.arrayBuffer()) : null;
          }
        : undefined,
    });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="alfred-data-${new Date().toISOString().slice(0, 10)}.zip"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    logError("export-data", error);
    return fail("Your data couldn’t be prepared. Try again.", 500);
  }
}
