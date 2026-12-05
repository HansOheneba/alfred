/** Who a team announcement goes to, and how the back office says it. Safe for the browser: no database here. */
export const AUDIENCES = ["everyone", "iphone", "android", "person"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const AUDIENCE_LABEL: Record<Audience, string> = { everyone: "Everyone", iphone: "iPhone", android: "Android", person: "Choose people" };
/** How an announcement goes out: in app is the chat card and notifications. */
export const CHANNELS = ["app", "email", "both"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { app: "In app", email: "Email", both: "Both" };
export const inApp = (channel: Channel) => channel !== "email";
export const byEmail = (channel: Channel) => channel !== "app";
export const TITLE_MAX = 80;
export const BODY_MAX = 400;

/** The most people one send can be chosen for. */
export const PEOPLE_MAX = 200;

/** For each choice: live devices ("everyone" is every live subscription, computers included), and emails to people with news emails on. */
export type Reach = { devices: Record<Exclude<Audience, "person">, number>; emails: Record<Exclude<Audience, "person">, number> };
/** Someone with an account, how many devices have their notifications on, and whether they get news by email. */
export type Person = { email: string; devices: number; news: boolean };

/** "37 Android phones", "1 iPhone", "128 devices". */
export function deviceCount(count: number, audience: Audience = "everyone"): string {
  const noun = audience === "iphone" ? "iPhone" : audience === "android" ? "Android phone" : "device";
  return `${count.toLocaleString("en-GB")} ${noun}${count === 1 ? "" : "s"}`;
}

/** "1 email", "40 emails". */
export const emailCount = (count: number) => `${count.toLocaleString("en-GB")} email${count === 1 ? "" : "s"}`;

/** "1 person", "3 people". */
export const peopleCount = (count: number) => `${count.toLocaleString("en-GB")} ${count === 1 ? "person" : "people"}`;

/** Who a send went to, said once: the one email, or how many people. */
export const chosenPeople = (emails: readonly string[]) => (emails.length === 1 ? emails[0] : peopleCount(emails.length));
