import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AuthForm } from "@/app/auth-form";

export default function SignInStudy({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  const screen = (await searchParams).screen;
  if (screen === "create") return <AuthForm mode="sign-up" />;
  if (screen === "code") return <AuthForm mode="sign-in" preview={{ screen: "verify", email: "ama.mensah@example.com", code: "481" }} />;
  if (screen === "new-password") return <AuthForm mode="sign-in" preview={{ screen: "new-password", email: "ama.mensah@example.com", code: "" }} />;
  if (screen === "password") return <AuthForm mode="sign-in" preview={{ screen: "credentials", method: "password", email: "ama.mensah@example.com", code: "" }} />;
  return <AuthForm mode="sign-in" />;
}
