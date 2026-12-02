/**
 * Reading bank texts and importing statements stay out of the app until
 * NEXT_PUBLIC_ALFRED_BANK is "on". Nothing points people to them meanwhile;
 * the code and any saved bank data are kept as they are.
 */
export function bankImportOn(value = process.env.NEXT_PUBLIC_ALFRED_BANK): boolean {
  return value?.trim().toLowerCase() === "on";
}
