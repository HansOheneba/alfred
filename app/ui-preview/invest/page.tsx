import { redirect } from "next/navigation";

/** Investments are part of Activity now. */
export default function InvestStudy() {
  redirect("/ui-preview/activity?view=investments");
}
