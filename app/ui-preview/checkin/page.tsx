import { notFound } from "next/navigation";

import { CheckinTakeover } from "@/app/components/checkin-takeover";

/** The full-screen check-in with a made-up person. Never in a production build. */
export default function CheckinStudy() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <CheckinTakeover ownerId="preview" />;
}
