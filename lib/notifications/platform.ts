/** Which kind of phone a notification subscription is on. Computers, iPads and anything unsure are "other". */
export const PUSH_PLATFORMS = ["iphone", "android", "other"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

/** From the browser that subscribed: Alfred on an iPhone's Home Screen still says iPhone; Android phones say Mobile, tablets don't. */
export function pushPlatform(userAgent: string | null | undefined): PushPlatform {
  const ua = userAgent ?? "";
  if (/\b(iPhone|iPod)\b/.test(ua)) return "iphone";
  if (/\bAndroid\b/.test(ua) && /\bMobile\b/.test(ua)) return "android";
  return "other";
}
