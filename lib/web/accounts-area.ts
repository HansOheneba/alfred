export function accountsAreaOn(value = process.env.NEXT_PUBLIC_ALFRED_ACCOUNTS): boolean {
  return value?.trim().toLowerCase() === "on";
}
