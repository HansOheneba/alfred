import { NOT_INVITED } from "@/lib/auth/invites";

export function googleSignInOn(value = process.env.NEXT_PUBLIC_ALFRED_GOOGLE_SIGN_IN): boolean {
  return value?.trim().toLowerCase() === "on";
}

export type GoogleSignInFailure = "not-invited" | "google";

export function googleSignInError(code: string | null | undefined): string | null {
  if (code === "not-invited") return NOT_INVITED;
  if (code === "google") return "Alfred couldn't sign you in with Google. Try again or use your email.";
  return null;
}
