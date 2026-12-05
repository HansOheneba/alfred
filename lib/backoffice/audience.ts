/** Who a team announcement goes to, and how the back office says it. Safe for the browser: no database here. */
export const AUDIENCES = ["everyone", "iphone", "android", "person"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const AUDIENCE_LABEL: Record<Audience, string> = { everyone: "Everyone", iphone: "iPhone", android: "Android", person: "Choose people" };
/** Where Show me under an announcement in Chat opens. Only these pages, never a typed address. */
export const SHOW_ME = ["nothing", "automated-logging", "budgets", "activity", "settings"] as const;
export type ShowMe = (typeof SHOW_ME)[number];
export type ShowMePage = Exclude<ShowMe, "nothing">;
export const SHOW_ME_LABEL: Record<ShowMe, string> = { nothing: "Nothing", "automated-logging": "Automated logging", budgets: "Budgets", activity: "Activity", settings: "Settings" };
export const SHOW_ME_HREF: Record<ShowMePage, string> = { "automated-logging": "/onboarding/texts", budgets: "/budgets", activity: "/activity", settings: "/settings" };
export const isShowMePage = (value: unknown): value is ShowMePage => typeof value === "string" && value !== "nothing" && (SHOW_ME as readonly string[]).includes(value);
export const TITLE_MAX = 80;
export const BODY_MAX = 400;

/** The most people one send can be chosen for. */
export const PEOPLE_MAX = 200;

/** Live devices for each choice; "everyone" is every live subscription, computers included. */
export type Reach = { everyone: number; iphone: number; android: number };
/** Someone with an account, and how many devices have their notifications on. */
export type Person = { email: string; devices: number };

/** "37 Android phones", "1 iPhone", "128 devices". */
export function deviceCount(count: number, audience: Audience = "everyone"): string {
  const noun = audience === "iphone" ? "iPhone" : audience === "android" ? "Android phone" : "device";
  return `${count.toLocaleString("en-GB")} ${noun}${count === 1 ? "" : "s"}`;
}

/** "1 person", "3 people". */
export const peopleCount = (count: number) => `${count.toLocaleString("en-GB")} ${count === 1 ? "person" : "people"}`;

/** Who a send went to, said once: the one email, or how many people. */
export const chosenPeople = (emails: readonly string[]) => (emails.length === 1 ? emails[0] : peopleCount(emails.length));
