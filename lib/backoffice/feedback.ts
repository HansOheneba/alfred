import type { FeedbackKind } from "@/lib/feedback/send";

/** Where the team is with a piece of feedback. */
export const FEEDBACK_STATUSES = ["new", "seen", "done"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const STATUS_LABEL: Record<FeedbackStatus, string> = { new: "New", seen: "Seen", done: "Done" };

export const isFeedbackStatus = (value: unknown): value is FeedbackStatus => (FEEDBACK_STATUSES as readonly unknown[]).includes(value);

/** What the person picked, as the badge shows it, and the badge's tone. */
export const KIND_BADGE: Record<FeedbackKind, { label: string; tone: "over" | "neutral" | "accent" }> = {
  broke: { label: "Something broke", tone: "over" },
  confusing: { label: "Confusing", tone: "neutral" },
  idea: { label: "An idea", tone: "accent" },
};

export type FeedbackItem = {
  id: string;
  kind: FeedbackKind | null;
  body: string;
  status: FeedbackStatus;
  createdAt: string;
  senderName: string;
  senderEmail: string | null;
  device: string | null;
  screenshots: string[];
};

export type FeedbackNote = { id: string; authorName: string; body: string; createdAt: string };

/** The phone or computer and browser, in a few words, from a user agent: "iPhone, Safari". */
export function shortDevice(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const device = /iPhone/.test(userAgent) ? "iPhone"
    : /iPad/.test(userAgent) ? "iPad"
      : /Android/.test(userAgent) ? "Android"
        : /Macintosh|Mac OS X/.test(userAgent) ? "Mac"
          : /Windows/.test(userAgent) ? "Windows"
            : /Linux/.test(userAgent) ? "Linux" : null;
  const browser = /EdgA?\//.test(userAgent) ? "Edge"
    : /SamsungBrowser\//.test(userAgent) ? "Samsung Internet"
      : /(?:CriOS|Chrome)\//.test(userAgent) ? "Chrome"
        : /(?:FxiOS|Firefox)\//.test(userAgent) ? "Firefox"
          : /Safari\//.test(userAgent) ? "Safari" : null;
  const parts = [device, browser].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
