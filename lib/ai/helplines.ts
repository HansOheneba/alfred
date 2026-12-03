/**
 * Helplines Alfred may name when someone shares something painful, by the
 * country their profile time zone puts them in. Every number was checked
 * against the source beside it on 3 Dec 2026; add a country only the same way.
 */

type Country = "GH" | "NG" | "KE" | "GB" | "US";

/** One line per country: who to call, the number, and what it's for. */
const LINES: Record<Country, string> = {
  // https://findahelpline.com/countries/gh (marked verified), https://gna.org.gh/2026/09/mha-calls-for-compassionate-approach-to-suicide-prevention/
  GH: "Mental Health Authority 0800 678 678, to talk to a counsellor about anything hard.",
  // https://lifeline-international.com/member/nigeria-surpin/
  NG: "SURPIN 0800 078 7746, free, any time, for anyone struggling or thinking of suicide.",
  // https://africa.unwomen.org/en/stories/news/2024/10/kenyas-national-toll-free-helpline-1195-a-lifeline-for-gender-based-violence-survivors
  KE: "1195, free, any time, for abuse, assault or violence at home.",
  // https://www.samaritans.org/how-we-can-help/contact-samaritan/ and https://www.nationaldahelpline.org.uk/
  GB: "Samaritans 116 123, free, any time, for anyone struggling. National Domestic Abuse Helpline 0808 2000 247, free, any time.",
  // https://988lifeline.org/, https://rainn.org/help-and-healing/hotline/ and https://www.thehotline.org/
  US: "988 (call or text), any time, for anyone struggling. RAINN 800-656-4673 for sexual assault. National Domestic Violence Hotline 800-799-7233.",
};

const US_ZONES = [
  "America/New_York", "America/Detroit", "America/Kentucky/Louisville", "America/Kentucky/Monticello",
  "America/Indiana/Indianapolis", "America/Indiana/Vincennes", "America/Indiana/Winamac", "America/Indiana/Marengo",
  "America/Indiana/Petersburg", "America/Indiana/Vevay", "America/Chicago", "America/Indiana/Tell_City",
  "America/Indiana/Knox", "America/Menominee", "America/North_Dakota/Center", "America/North_Dakota/New_Salem",
  "America/North_Dakota/Beulah", "America/Denver", "America/Boise", "America/Phoenix", "America/Los_Angeles",
  "America/Anchorage", "America/Juneau", "America/Sitka", "America/Metlakatla", "America/Yakutat", "America/Nome",
  "America/Adak", "Pacific/Honolulu",
];

const COUNTRY_BY_ZONE: Record<string, Country> = {
  "Africa/Accra": "GH",
  "Africa/Lagos": "NG",
  "Africa/Nairobi": "KE",
  "Europe/London": "GB",
  ...Object.fromEntries(US_ZONES.map((zone) => [zone, "US" as const])),
};

/** The prompt line naming the helplines for where this person is, or saying there are none. */
export function helplineLine(timezone: string): string {
  const country = COUNTRY_BY_ZONE[timezone];
  return `Helplines where they are: ${country ? LINES[country] : "none known."}`;
}

/** The rule for every caring reply. It holds no number, so it stays in the cached part. */
export const HELPLINE_RULE =
  "When someone shares something painful, like abuse, assault, self-harm or a crisis, never give a helpline or number from memory. Name only a line from \"Helplines where they are\" that fits; otherwise point them to local emergency services or someone they trust.";
