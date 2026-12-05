import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthScreen } from "@/app/components/auth-screen";
import { isStopToken } from "@/lib/email/news";
import { StopForm } from "./stop-form";

export const metadata: Metadata = {
  title: "Stop these emails · Alfred",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ t?: string }> };

/** "Stop these emails" at the bottom of an announcement email lands here. */
export default function StopEmailsPage({ searchParams }: Props) {
  return <Suspense fallback={null}><StopEmails searchParams={searchParams} /></Suspense>;
}

async function StopEmails({ searchParams }: Props) {
  const { t } = await searchParams;
  return (
    <AuthScreen>
      {isStopToken(t) ? <StopForm token={t} /> : (
        <div className="auth-swap" role="status"><header><h1 className="auth-heading">This link doesn’t work</h1></header></div>
      )}
    </AuthScreen>
  );
}
