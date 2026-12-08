import type { NextConfig } from "next";

/** The browser talks to Supabase for sign-in and live chat updates; nothing else outside Alfred. */
function supabaseOrigins(): string[] {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return url.protocol === "https:" ? [url.origin, `wss://${url.host}`] : [];
  } catch {
    return [];
  }
}

/**
 * Pages use Partial Prerendering, which can't carry a per-request nonce, so
 * scripts keep 'unsafe-inline' (Next's "Without Nonces" setup). What this still
 * blocks: scripts and connections to other sites, Alfred inside someone else's
 * frame (clickjacking), plugins, and forms or <base> pointing elsewhere.
 */
export function contentSecurityPolicy(env: Record<string, string | undefined> = process.env): string {
  const dev = env.NODE_ENV === "development";
  // Vercel's toolbar runs on test builds only.
  const toolbar = env.VERCEL_ENV === "preview" ? ["https://vercel.live"] : [];
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} ${toolbar.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    // Feedback screenshots on the team pages open through short-lived Supabase storage links.
    `img-src 'self' data: blob: ${supabaseOrigins().slice(0, 1).join(" ")}`.trimEnd(),
    // The setup guide's video is fetched by the page and played from a blob, since iOS loads a video's src without staging's cookie.
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${[...supabaseOrigins(), ...toolbar].join(" ")}`,
    `frame-src 'self' ${toolbar.join(" ")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.map((directive) => directive.trim().replace(/\s+/g, " ")).join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // A download, not a page: inline, the Home Screen app swaps Alfred for the file with no way back.
        source: "/:file(.*\\.shortcut)",
        headers: [{ key: "Content-Disposition", value: 'attachment; filename="Send to Alfred.shortcut"' }],
      },
      {
        // Later rules win for the same header, so this stricter policy stays on the service worker.
        // The service worker must always be re-checked so updates reach installed apps.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
