/** Which database a back-office page or action works on. Safe for the browser: no keys here. */
export const DATA_SOURCES = ["live", "staging"] as const;
export type DataSource = (typeof DATA_SOURCES)[number];
export const SOURCE_LABEL: Record<DataSource, string> = { live: "Live", staging: "Staging" };

export const STAGING_APP_URL = "https://alfred-staging.designtechie.com";

export const isDataSource = (value: unknown): value is DataSource => value === "live" || value === "staging";

/** Links carry the source; live is the default and stays out of the address. */
export function withSource(path: string, source: DataSource, query: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  if (source !== "live") params.set("source", source);
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}
