import { showsBalanceTexts } from "@/lib/onboarding/balance-texts";

export const ANNOUNCEMENT_IDS = ["balance-texts"] as const;
export type AnnouncementId = (typeof ANNOUNCEMENT_IDS)[number];
export type AnnouncementAnswer = "set_up";

export type Audience = {
  userAgent: string | null;
  bankTextsOn: boolean;
  onboarded: boolean;
  textsConnected: boolean;
};

export type Announcement = {
  id: AnnouncementId;
  chat: string;
  title: string;
  href: string;
  inOnboarding(device: Pick<Audience, "userAgent" | "bankTextsOn">): boolean;
  shows(audience: Audience): boolean;
};

export const ANNOUNCEMENTS: Record<AnnouncementId, Announcement> = {
  "balance-texts": {
    id: "balance-texts",
    chat: "Something new: I can log your balance texts for you. Set it up once on your iPhone, and each payment text shows up here for you to confirm.",
    title: "Alfred can log your balance texts now",
    href: "/onboarding/texts",
    inOnboarding: ({ userAgent, bankTextsOn }) => showsBalanceTexts(userAgent, bankTextsOn),
    shows: (audience) => audience.onboarded && showsBalanceTexts(audience.userAgent, audience.bankTextsOn) && !audience.textsConnected,
  },
};

export function isAnnouncementId(value: unknown): value is AnnouncementId {
  return typeof value === "string" && (ANNOUNCEMENT_IDS as readonly string[]).includes(value);
}
