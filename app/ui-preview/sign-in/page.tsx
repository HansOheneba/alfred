import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AuthForm } from "@/app/auth-form";

/** Sign in on its email or code screen, for checking it without the sign-in service. Never in a production build. */
export default function SignInStudy({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  const code = (await searchParams).screen === "code";
  return <AuthForm mode="sign-in" preview={code ? { screen: "verify", email: "ama.mensah@example.com", code: "481" } : undefined} />;
}
