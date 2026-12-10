export function bankTextsOn(): boolean {
  return process.env.ALFRED_BANK_TEXTS === "on";
}

export function bankTextsOff(): Response {
  return Response.json({ ok: false, text: "Bank texts are switched off." }, { status: 410 });
}
