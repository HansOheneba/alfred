import { showsBalanceTexts } from "@/lib/onboarding/balance-texts";

/**
 * "Something new": features that onboarding shows new people, announced once to
 * people who finished onboarding before them. Home shows the pop-up and Alfred
 * says the same in Chat; an answer in either place closes both, for good.
 */
export const ANNOUNCEMENT_IDS = ["balance-texts"] as const;
export type AnnouncementId = (typeof ANNOUNCEMENT_IDS)[number];
export type AnnouncementAnswer = "set_up" | "not_now";

/** What the server knows about the person and device when Home opens. */
export type Audience = {
  userAgent: string | null;
  bankTextsOn: boolean;
  onboarded: boolean;
  /** A balance text has already reached Alfred through their key. */
  textsConnected: boolean;
};

export type Announcement = {
  id: AnnouncementId;
  /** Alfred's message in Chat. */
  chat: string;
  /** The pop-up's title on Home. */
  title: string;
  /** Where Set it up goes. */
  href: string;
  /** Alfred's reply to Not now, in either place: where to find it later. */
  notNow: string;
  /** Whether onboarding showed this feature to someone on this device. */
  inOnboarding(device: Pick<Audience, "userAgent" | "bankTextsOn">): boolean;
  /** Whether this person, on this device, should be told. */
  shows(audience: Audience): boolean;
};

export const ANNOUNCEMENTS: Record<AnnouncementId, Announcement> = {
  "balance-texts": {
    id: "balance-texts",
    chat: "Something new: I can log your balance texts for you. Set it up once on your iPhone, and each payment text shows up here for you to confirm.",
    title: "Alfred can log your balance texts now",
    href: "/onboarding/texts",
    notNow: "No problem. You can set it up any time in Settings, under Automated logging.",
    inOnboarding: ({ userAgent, bankTextsOn }) => showsBalanceTexts(userAgent, bankTextsOn),
    shows: (audience) => audience.onboarded && showsBalanceTexts(audience.userAgent, audience.bankTextsOn) && !audience.textsConnected,
  },
};

export function isAnnouncementId(value: unknown): value is AnnouncementId {
  return typeof value === "string" && (ANNOUNCEMENT_IDS as readonly string[]).includes(value);
}
