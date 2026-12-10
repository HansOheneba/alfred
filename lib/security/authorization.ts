import type { AppSettings, UserProfile } from "@/lib/config";

export function authorizeUser(
  telegramUserId: number,
  settings: Pick<AppSettings, "authorizedUserIds" | "google" | "currency" | "timezone">,
): UserProfile | null {
  if (!Number.isSafeInteger(telegramUserId)) return null;
  if (!settings.authorizedUserIds.includes(telegramUserId)) return null;
  return {
    profileId: String(telegramUserId),
    telegramUserId,
    spreadsheetId: settings.google?.spreadsheetId ?? "",
    currency: settings.currency,
    timezone: settings.timezone,
    preferredName: "",
    communicationPreference: "concise",
  };
}
