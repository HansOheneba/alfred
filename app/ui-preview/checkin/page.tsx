import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CheckinScreen, type Pending } from "@/app/components/checkin-takeover";

const pending: Pending = {
  slot: "evening", name: "Evening check-in", time: "8:00 PM", text: "Ama, evening check-in. How did today go?", strength: "wont_let_go",
  stats: {
    loggedToday: null,
    daysCheckedIn: 23,
    usual: [
      { label: "Dinner · GHS 60", say: "Dinner 60" },
      { label: "Bolt home · GHS 35", say: "Bolt home 35" },
      { label: "Water · GHS 5", say: "Water 5" },
    ],
  },
};

/**
 * The full-screen check-in with a made-up person. Never in a production build.
 * ?state=new is someone with no spends yet, so no "Usually around now".
 */
export default function CheckinStudy({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const shown = state === "new" ? { ...pending, stats: { loggedToday: null, daysCheckedIn: 0, usual: [] } } : pending;
  return <CheckinScreen pending={shown} />;
}
