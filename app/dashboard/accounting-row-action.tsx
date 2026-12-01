import Link from "next/link";
import { buttonClassName } from "@/app/components/button-styles";
import { accountsAreaOn } from "@/lib/web/accounts-area";

export function isAccountingRow(id: string) { return /^accounting(?:-fee|-tax)?:/.test(id); }

export function AccountingRowAction({ preview = false }: { preview?: boolean }) {
  if (!accountsAreaOn()) return null;
  return <Link href={`${preview ? "/ui-preview" : ""}/accounts?tab=activity`} className={buttonClassName({ variant: "ghost", size: "sm" })}>Manage in Accounts ↗</Link>;
}
