import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";

import { authCookieDomain } from "@/lib/web/cookie-domain";
import { googleFirstName } from "@/lib/onboarding/first-name";

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) return null;
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  return createServerClient(url, anonKey, {
    cookieOptions: { domain: authCookieDomain(headerStore.get("host")) },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
        }
      },
    },
  });
}

export function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

export async function getAuthUser() {
  await io();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const authorization = (await headers()).get("authorization");
  const token = authorization === null ? null : bearerToken(authorization);
  if (authorization !== null && !token) return null;
  const { data } = token ? await supabase.auth.getClaims(token) : await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const metadata = claims.user_metadata as { has_password?: unknown } | undefined;
  const proofs = Array.isArray(claims.amr) ? (claims.amr as { timestamp?: unknown }[]) : [];
  const signedInAt = Math.max(0, ...proofs.map((proof) => (typeof proof?.timestamp === "number" ? proof.timestamp : 0)));
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    hasPassword: metadata?.has_password === true,
    signedInAt,
    googleFirstName: googleFirstName(claims.app_metadata, claims.user_metadata),
  };
}
