import { NOT_INVITED } from "@/lib/auth/invites";

/**
 * "Continue with Google" shows only once Google is set up in Supabase
 * (Authentication → Providers → Google) and this is set to "on". Before that,
 * the button would lead to a Supabase error page.
 */
export function googleSignInOn(value = process.env.NEXT_PUBLIC_ALFRED_GOOGLE_SIGN_IN): boolean {
  return value?.trim().toLowerCase() === "on";
}

/** Why the callback sent someone back to sign in, as the address carries it. */
export type GoogleSignInFailure = "not-invited" | "google";

export function googleSignInError(code: string | null | undefined): string | null {
  if (code === "not-invited") return NOT_INVITED;
  if (code === "google") return "Alfred couldn't sign you in with Google. Try again or use your email.";
  return null;
}
