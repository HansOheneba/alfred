import type { SetupFacts } from "@/lib/onboarding/answers";
export const LIMITS = {
  maxBodyBytes: 65_536,
  maxUserTextChars: 2_000,
  maxModelTokens: 900,
  aiTimeoutMs: 20_000,
  googleTimeoutMs: 15_000,
  pendingTtlMs: 15 * 60 * 1000,
  processingStaleMs: 45_000,
  rateLimit: 20,
  rateWindowMs: 60_000,
  maxTransactionsPerMessage: 10,
  maxHistory: 20,
  recentContext: 8,
  /** The most one payment, budget or goal can be, in minor units: 999,999,999,999.99, as the database allows. */
  maxMinor: 99_999_999_999_999,
} as const;

export const DEFAULT_TIMEZONE = "Africa/Accra";
export const DEFAULT_CURRENCY = "GHS";
/** An https origin from the environment, or the live address. Staging sets its own; nothing else does. */
function origin(value: string | undefined, live: string): string {
  return value && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value) ? value : live;
}

/** The app: sign-in, chat and everything signed in. Staging sets NEXT_PUBLIC_ALFRED_APP_URL. */
export const APP_URL = origin(process.env.NEXT_PUBLIC_ALFRED_APP_URL, "https://app.alfred.designtechie.com");
/** The website: the beta page, Privacy and Terms. Its /api keeps answering older callers. Staging sets NEXT_PUBLIC_ALFRED_SITE_URL. */
export const SITE_URL = origin(process.env.NEXT_PUBLIC_ALFRED_SITE_URL, "https://alfred.designtechie.com");
/** The team's back office: Waitlist, Feedback, Usage and Log. Only production serves it. */
export const ADMIN_URL = "https://admin.alfred.designtechie.com";
/** Where links into the app point. */
export const DASHBOARD_URL = APP_URL;

export type GoogleSettings = {
  clientEmail: string;
  privateKey: string;
  spreadsheetId: string;
};

/** Claude models Alfred calls: `model` for everyday turns, `strongModel` for turns that need more care. */
export type ModelSettings = {
  apiKey: string;
  model: string;
  strongModel: string;
};

export const DEFAULT_MODEL = "claude-haiku-5-5";
export const DEFAULT_STRONG_MODEL = "claude-sonnet-5-5";

/** The live database. */
export const ALFRED_SUPABASE_PROJECT_REF = "jcenaxceqynywmottkxu";
/** The staging database: the same structure with test data only. Both sit behind the same pooler. */
export const ALFRED_STAGING_PROJECT_REF = "ernvtfhwxttnrqfgxsnc";
/** The only databases Alfred will connect to; SUPABASE_URL picks one. */
export const ALFRED_SUPABASE_PROJECT_REFS = [ALFRED_SUPABASE_PROJECT_REF, ALFRED_STAGING_PROJECT_REF] as const;
export type AlfredProjectRef = (typeof ALFRED_SUPABASE_PROJECT_REFS)[number];
export const ALFRED_SUPABASE_HOST = "aws-0-eu-west-1.pooler.supabase.com";
export const ALFRED_SUPABASE_USER = "postgres.jcenaxceqynywmottkxu";

export type SupabaseSettings = {
  projectRef: AlfredProjectRef;
  host: typeof ALFRED_SUPABASE_HOST;
  user: `postgres.${AlfredProjectRef}`;
  database: "postgres";
  password: string;
};

export type AppSettings = {
  telegramBotToken: string;
  webhookSecret: string;
  ai: ModelSettings | null;
  google: GoogleSettings | null;
  supabase: SupabaseSettings | null;
  authorizedUserIds: number[];
  timezone: string;
  currency: string;
  confirmTransactions: "auto" | "always";
};

export type StudioSettings = {
  ai: ModelSettings;
  google: GoogleSettings | null;
  supabase: SupabaseSettings;
  authorizedUserIds: number[];
  timezone: string;
  currency: string;
  confirmTransactions: "auto" | "always";
  /** The turn is text read from a screenshot, which could carry words someone else wrote. */
  fromScreenshot?: boolean;
  /** The picture this turn's words were read from, for the model to look at on this turn only. */
  picture?: { mime: string; base64: string } | null;
  /** The browser the message came from, for answers that depend on the device. */
  userAgent?: string | null;
};

export type CommunicationPreference = "concise" | "detailed";

export type UserProfile = {
  profileId: string;
  telegramUserId: number | null;
  spreadsheetId: string;
  currency: string;
  timezone: string;
  preferredName: string;
  communicationPreference: CommunicationPreference;
  /** Private guidance on tone for this person, from public.assistant_notes. */
  toneNote?: string;
  /** What they told Alfred during onboarding. */
  setup?: SetupFacts;
};
