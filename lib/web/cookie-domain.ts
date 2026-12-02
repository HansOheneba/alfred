import { APP_URL, SITE_URL } from "@/lib/config";

export const APP_HOST = new URL(APP_URL).host;
export const SITE_HOST = new URL(SITE_URL).host;
/** Both addresses share sign-in cookies, so moving between them keeps people signed in. */
export const SHARED_COOKIE_DOMAIN = `.${SITE_HOST}`;

export function hostOf(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().split(":")[0];
}

/** The cookie domain for sign-in on either address; none elsewhere (local, previews). */
export function authCookieDomain(host: string | null | undefined): string | undefined {
  const name = hostOf(host);
  return name === SITE_HOST || name.endsWith(SHARED_COOKIE_DOMAIN) ? SHARED_COOKIE_DOMAIN : undefined;
}
