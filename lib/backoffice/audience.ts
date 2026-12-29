export const AUDIENCES = ["everyone", "iphone", "android", "person"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const AUDIENCE_LABEL: Record<Audience, string> = { everyone: "Everyone", iphone: "iPhone", android: "Android", person: "Choose people" };
export const CHANNELS = ["app", "email", "both"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { app: "In app", email: "Email", both: "Both" };
export const inApp = (channel: Channel) => channel !== "email";
export const byEmail = (channel: Channel) => channel !== "app";
export const TITLE_MAX = 80;
export const BODY_MAX = 400;

export const PEOPLE_MAX = 200;

export type Reach = { devices: Record<Exclude<Audience, "person">, number>; emails: Record<Exclude<Audience, "person">, number> };
export type Person = { email: string; devices: number; news: boolean };

export function deviceCount(count: number, audience: Audience = "everyone"): string {
  const noun = audience === "iphone" ? "iPhone" : audience === "android" ? "Android phone" : "device";
  return `${count.toLocaleString("en-GB")} ${noun}${count === 1 ? "" : "s"}`;
}

export const emailCount = (count: number) => `${count.toLocaleString("en-GB")} email${count === 1 ? "" : "s"}`;

export const peopleCount = (count: number) => `${count.toLocaleString("en-GB")} ${count === 1 ? "person" : "people"}`;

export const chosenPeople = (emails: readonly string[]) => (emails.length === 1 ? emails[0] : peopleCount(emails.length));
