import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AuthForm } from "@/app/auth-form";

/** Sign in on its email, password or code screen, or Create an account, for checking it without the sign-in service. Never in a production build. */
export default function SignInStudy({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  const screen = (await searchParams).screen;
  if (screen === "create") return <AuthForm mode="sign-up" />;
  if (screen === "code") return <AuthForm mode="sign-in" preview={{ screen: "verify", email: "ama.mensah@example.com", code: "481" }} />;
  if (screen === "password") return <AuthForm mode="sign-in" preview={{ screen: "credentials", method: "password", email: "ama.mensah@example.com", code: "" }} />;
  return <AuthForm mode="sign-in" />;
}
