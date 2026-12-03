import { paymentsCsv } from "@/lib/accounts/payments-csv";
import { logError } from "@/lib/log";
import { fail, requireOwner } from "@/lib/web/api";

/** Activity's Download: payments only, as a spreadsheet. */
export async function GET(): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    return new Response(await paymentsCsv(owner.store, owner.profile.profileId), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="alfred-transactions.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    logError("export", error);
    return fail("The export could not be prepared.", 500);
  }
}
