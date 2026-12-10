export const PUSH_PLATFORMS = ["iphone", "android", "other"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export function pushPlatform(userAgent: string | null | undefined): PushPlatform {
  const ua = userAgent ?? "";
  if (/\b(iPhone|iPod)\b/.test(ua)) return "iphone";
  if (/\bAndroid\b/.test(ua) && /\bMobile\b/.test(ua)) return "android";
  return "other";
}
