"use client";

import { createBrowserClient } from "@supabase/ssr";

import { authCookieDomain } from "@/lib/web/cookie-domain";

export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) {
    throw new Error("Supabase browser configuration is missing.");
  }
  return createBrowserClient(url, anonKey, { cookieOptions: { domain: authCookieDomain(window.location.hostname) } });
}
