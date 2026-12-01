/** The first name a Google sign-up came with, to fill in "What should Alfred call you?". Empty for anyone else. */
export function googleFirstName(appMetadata: unknown, userMetadata: unknown): string {
  const app = (appMetadata ?? {}) as { provider?: unknown; providers?: unknown };
  const google = app.provider === "google" || (Array.isArray(app.providers) && app.providers.includes("google"));
  if (!google) return "";
  const meta = (userMetadata ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof meta[key] === "string" ? (meta[key] as string).trim() : "");
  const first = text("given_name") || text("full_name").split(/\s+/)[0] || text("name").split(/\s+/)[0] || "";
  // A name, not an email address someone used as their display name.
  return first.includes("@") ? "" : first.slice(0, 40);
}
