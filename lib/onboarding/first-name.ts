export function googleFirstName(appMetadata: unknown, userMetadata: unknown): string {
  const app = (appMetadata ?? {}) as { provider?: unknown; providers?: unknown };
  const google = app.provider === "google" || (Array.isArray(app.providers) && app.providers.includes("google"));
  if (!google) return "";
  const meta = (userMetadata ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof meta[key] === "string" ? (meta[key] as string).trim() : "");
  const first = text("given_name") || text("full_name").split(/\s+/)[0] || text("name").split(/\s+/)[0] || "";
  return first.includes("@") ? "" : first.slice(0, 40);
}
