import { notFound, redirect } from "next/navigation";
import { accountsAreaOn } from "@/lib/web/accounts-area";

export default function ReviewPage() {
  if (!accountsAreaOn()) notFound();
  redirect("/accounts?tab=needs-attention");
}
