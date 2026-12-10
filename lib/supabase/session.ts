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
          // The proxy refreshes the session when a Server Component cannot set cookies.
        }
      },
    },
  });
}

/**
 * The access token the iPhone app sends as `Authorization: Bearer <token>`.
 * The app keeps its Supabase session on the phone and has no cookies.
 */
export function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

export async function getAuthUser() {
  // Supabase compares the session expiry to Date.now(). Cache Components blocks
  // that read outside the dynamic stage, including during the runtime prerender.
  await io();
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  // A request with an Authorization header is judged by that token alone, never
  // by a cookie that happens to come with it. An expired token is refused here
  // and the app refreshes its session.
  const authorization = (await headers()).get("authorization");
  const token = authorization === null ? null : bearerToken(authorization);
  if (authorization !== null && !token) return null;
  // The project signs sessions with an asymmetric key, so getClaims verifies the
  // JWT locally instead of asking Supabase Auth on every render (an extra round trip).
  const { data } = token ? await supabase.auth.getClaims(token) : await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const metadata = claims.user_metadata as { has_password?: unknown } | undefined;
  // When this session last proved who it is (a code or a password), in seconds, from the token's sign-in record.
  const proofs = Array.isArray(claims.amr) ? (claims.amr as { timestamp?: unknown }[]) : [];
  const signedInAt = Math.max(0, ...proofs.map((proof) => (typeof proof?.timestamp === "number" ? proof.timestamp : 0)));
  // Set when they save a password in Settings, so the profile can say "Change" rather than "Add a password".
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    hasPassword: metadata?.has_password === true,
    signedInAt,
    googleFirstName: googleFirstName(claims.app_metadata, claims.user_metadata),
  };
}
