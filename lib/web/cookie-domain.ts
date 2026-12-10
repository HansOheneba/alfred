import { ADMIN_URL, APP_URL, SITE_URL } from "@/lib/config";

export const APP_HOST = new URL(APP_URL).host;
export const SITE_HOST = new URL(SITE_URL).host;
export const ADMIN_HOST = new URL(ADMIN_URL).host;
export const SHARED_COOKIE_DOMAIN = `.${SITE_HOST}`;

export function hostOf(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().split(":")[0];
}

export function authCookieDomain(host: string | null | undefined): string | undefined {
  const name = hostOf(host);
  return name === SITE_HOST || name.endsWith(SHARED_COOKIE_DOMAIN) ? SHARED_COOKIE_DOMAIN : undefined;
}
