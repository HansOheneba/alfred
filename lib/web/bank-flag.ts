export function bankImportOn(value = process.env.NEXT_PUBLIC_ALFRED_BANK): boolean {
  return value?.trim().toLowerCase() === "on";
}
