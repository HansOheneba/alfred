import { redirect } from "next/navigation";

/** Investments live under Activity now. */
export default function InvestmentsPage() {
  redirect("/activity?view=investments");
}
