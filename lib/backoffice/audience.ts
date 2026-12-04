/** Who a team announcement goes to, and how the back office says it. Safe for the browser: no database here. */
export const AUDIENCES = ["everyone", "iphone", "android", "person"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const AUDIENCE_LABEL: Record<Audience, string> = { everyone: "Everyone", iphone: "iPhone", android: "Android", person: "One person" };
export const TITLE_MAX = 80;
export const BODY_MAX = 400;

/** Live phones for each choice; "everyone" is every live subscription, computers included. */
export type Reach = { everyone: number; iphone: number; android: number };
export type PersonReach = { found: false } | { found: true; phones: number };

/** "37 Android phones", "1 iPhone", "128 phones". */
export function phoneCount(count: number, audience: Audience = "everyone"): string {
  const noun = audience === "iphone" ? "iPhone" : audience === "android" ? "Android phone" : "phone";
  return `${count.toLocaleString("en-GB")} ${noun}${count === 1 ? "" : "s"}`;
}
