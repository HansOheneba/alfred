/**
 * Bank and mobile money texts are switched off for now: nothing new is taken
 * in, asked about, sorted or listed as waiting. Payments already saved from
 * them stay. Set ALFRED_BANK_TEXTS=on to bring the whole flow back.
 */
export function bankTextsOn(): boolean {
  return process.env.ALFRED_BANK_TEXTS === "on";
}

/** What every bank-text endpoint answers while the flow is off. */
export function bankTextsOff(): Response {
  return Response.json({ ok: false, text: "Bank texts are switched off." }, { status: 410 });
}
