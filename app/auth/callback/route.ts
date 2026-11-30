import { NextResponse } from "next/server";

import { openAccount } from "@/lib/accounts/settings-store";
import type { GoogleSignInFailure } from "@/lib/auth/google";
import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { createSupabaseServerClient } from "@/lib/supabase/session";

/** Where Google (or an emailed link) returns people. Someone new gets an account here. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const back = (failure: GoogleSignInFailure) => NextResponse.redirect(new URL(`/login?error=${failure}`, url.origin));

  // Google or Supabase refused, or the person cancelled at Google.
  if (url.searchParams.get("error")) return back("google");

  const code = url.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/", url.origin));

  const supabase = await createSupabaseServerClient();
  if (!supabase) return back("google");
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return back("google");

  try {
    await openAccount(getStudioSettings().supabase, data.user);
  } catch (failure) {
    // The account opens again on the first page load, so let them in.
    logError("auth_callback_open_account", failure);
  }
  return NextResponse.redirect(new URL("/", url.origin));
}
