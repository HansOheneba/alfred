/**
 * When someone says they want to end their life or hurt themself, Alfred
 * answers straight away with a helpline, not the model. The line comes from
 * the currency they chose, since that's the best sign of where they are.
 */

/** Words that say someone may be thinking of ending their life or hurting themself. Figures of speech like "this bill is killing me" don't match. */
const CRISIS = [
  /\bsuicid(?:e|al)\b/i,
  /\bkill(?:ing)? my ?self\b/i,
  /\bend(?:ing)? (?:my|it) (?:life|all)\b/i,
  /\bend it all\b/i,
  /\btake my (?:own )?life\b/i,
  /\b(?:i )?(?:want|wanna|going) to die\b/i,
  /\b(?:don'?t|do not) want to (?:live|be alive|be here|wake up)(?: anymore| any more)?\b/i,
  /\bno (?:reason|point) (?:to|in) (?:live|living|go on|going on)\b/i,
  /\bbetter off dead\b/i,
  /\b(?:hurt|harm|cut)(?:ing)? my ?self\b/i,
  /\bself[- ]?harm\b/i,
  // "I'm not safe", "I don't feel safe right now".
  /\b(?:i'?m|i am|i feel|i'?m feeling)(?: really| just| so)? (?:not safe|unsafe)\b/i,
  /\bi (?:don'?t|do not) feel safe\b/i,
];

/** A reply that checks on someone's safety or points them to a helpline, whoever wrote it. */
const SAFETY_CHECK = /\b(?:crisis|lifeline|helpline|samaritans)\b|\bcall or text 9-?8-?8\b|\b(?:not |un)safe\b|\bsomeone (?:with|around) you\b/i;

export function checksOnSafety(text: string): boolean {
  return SAFETY_CHECK.test(text);
}

export function soundsLikeCrisis(text: string): boolean {
  return CRISIS.some((pattern) => pattern.test(text));
}

type Helpline = { line: string; emergency: string };

/** Checked 1 Dec 2026. Each currency's country; the euro gets the number most of Europe shares. */
const HELPLINES: Record<string, Helpline> = {
  USD: { line: "Call or text 988 to reach the 988 Suicide & Crisis Lifeline. It's free, any time, day or night.", emergency: "911" },
  CAD: { line: "Call or text 9-8-8 to reach the Suicide Crisis Helpline. It's free, any time, day or night.", emergency: "911" },
  GBP: { line: "Call Samaritans free on 116 123, any time, day or night.", emergency: "999" },
  EUR: { line: "In most of Europe you can call 116 123 for free to talk to someone who'll listen.", emergency: "112" },
  GHS: { line: "Call the Mental Health Authority's free line on 0800 678 678 to talk to someone.", emergency: "112" },
  NGN: { line: "Call SURPIN's free helpline on 0800 078 7746 to talk to someone.", emergency: "112" },
  KES: { line: "Call the Kenya Red Cross free on 1199, or Befrienders Kenya on 0722 178 177.", emergency: "999" },
  ZAR: { line: "Call the SADAG Suicide Crisis Helpline free on 0800 567 567, any time, day or night.", emergency: "112" },
};

export function helplineFor(currency: string): Helpline | null {
  return HELPLINES[currency.toUpperCase()] ?? null;
}

/** The reply for someone who may be in crisis, with the helpline for their currency. */
export function crisisReply(currency: string): string {
  const help = helplineFor(currency);
  return [
    "I'm really sorry you're feeling this way. You don't have to carry this on your own.",
    help ? help.line : "Please reach out to a crisis line where you are. findahelpline.com lists free ones for your country.",
    `If you might act on these thoughts or you're in danger right now, call ${help ? help.emergency : "your local emergency number"}.`,
    "Money troubles can be worked through, and I'm here to help with that whenever you're ready.",
  ].join("\n\n");
}
