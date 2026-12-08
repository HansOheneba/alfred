import type { ChatMessageRecord, MessageLog } from "@/lib/accounts/messages";
import { iosTooOld, OLDEST_IOS, showsBalanceTexts } from "@/lib/onboarding/balance-texts";

/**
 * Setting up automated logging inside Chat. Alfred offers, then each step of the setup screens is one
 * card from Alfred in the conversation. A button press (or, at Link, the shortcut checking in) moves it
 * on, never the model.
 */
export const SETUP_STEPS = ["offer", "copy", "add", "link", "automation", "done"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
/** An Alfred message that is one of the walkthrough's cards. */
export type SetupGuide = { step: SetupStep };
/** The steps a button press moves to; the offer comes only from Alfred's answer. */
export const SETUP_MOVES = ["copy", "add", "link", "automation", "done"] as const;
export type SetupMove = (typeof SETUP_MOVES)[number];

export const SETUP_INTENT = "setup:balance-texts";

/** Each card as the setup screens say it: the step count over the title, and any words under it. */
export const SETUP_CARDS: Record<SetupMove, { count?: string; title: string; words?: string }> = {
  copy: { count: "Step 1 of 4", title: "Copy your key" },
  add: { count: "Step 2 of 4", title: "Add the shortcut" },
  link: { count: "Step 3 of 4", title: "Link to your account" },
  automation: { count: "Step 4 of 4", title: "Last step: turn on the automation" },
  done: { title: "Almost there", words: "I’ll know it’s on when your next payment text comes through." },
};

/**
 * How the walkthrough moves: the step each one follows ("anywhere" starts it over), what the person
 * tapped to get there, saved as their message (null when Alfred moves on by itself; Copy your key comes from
 * Set it up for me or, back from linking, Add it again), Alfred's line
 * before the card, and the card as a chat message, which is what Alfred reads back later.
 */
const MOVES: Record<SetupMove, { after: SetupStep | "anywhere"; said: (at: SetupStep | null) => string | null; before?: string; text: string }> = {
  copy: { after: "anywhere", said: (at) => (at === "link" ? "Add it again" : "Set it up for me"), text: "Step 1 of 4: Copy your key" },
  add: { after: "copy", said: () => "Copy my key", text: "Step 2 of 4: Add the shortcut" },
  link: { after: "add", said: () => "I’ve added it", text: "Step 3 of 4: Link to your account" },
  automation: { after: "link", said: () => null, before: "You’re linked.", text: "Last step: turn on the automation" },
  done: { after: "automation", said: () => "Done", text: "Almost there. I’ll know it’s on when your next payment text comes through." },
};

export const SETUP_OFFER = "I can set it up with you right here. It takes about two minutes on your iPhone.";
export const SETUP_ON_IPHONE_ONLY = "Automated logging works on iPhone for now. Open Alfred on your iPhone and ask me there, and I’ll set it up with you.";
export const SETUP_AGAIN = { unlinked: "Automated logging is unlinked.", off: "Automated logging is off." } as const;
const SETUP_AGAIN_OFFER = "I can set it up again with you right here whenever you like.";
export const SETUP_NEEDS_NEWER_IOS = `Automated logging needs iOS ${OLDEST_IOS} or later. Once your iPhone is updated, ask me again and I’ll set it up with you.`;
export const SETUP_SWITCHED_OFF = "Automated logging is switched off for now, so there’s nothing to set up yet.";

/** Alfred's answer to "how do I set it up?": the walkthrough's first card where this device can do it, plain words where it can't. */
export function setupOffer(userAgent: string | null | undefined, bankTextsOn: boolean): { text: string; setupGuide?: SetupGuide } {
  if (!bankTextsOn) return { text: SETUP_SWITCHED_OFF };
  if (/\biPhone\b/.test(userAgent ?? "") && iosTooOld(userAgent ?? null)) return { text: SETUP_NEEDS_NEWER_IOS };
  if (!showsBalanceTexts(userAgent ?? null, true)) return { text: SETUP_ON_IPHONE_ONLY };
  return { text: SETUP_OFFER, setupGuide: { step: "offer" } };
}

/**
 * Unlink or Turn off in Settings: Alfred puts the walkthrough's first card back in Chat, so setting it up
 * again is one tap. Keyed on the time, so each one posts one card.
 */
export async function offerSetupAgain(log: MessageLog, ownerId: string, why: keyof typeof SETUP_AGAIN, now: Date): Promise<void> {
  await log.append({ ownerId, role: "assistant", channel: "web", body: `${SETUP_AGAIN[why]} ${SETUP_AGAIN_OFFER}`, clientId: `setup_offer_${why}_${now.getTime()}`, intent: SETUP_INTENT, setupGuide: { step: "offer" } });
}

/** How many recent messages are searched for the walkthrough's newest card. */
const RECENT = 40;

/**
 * Moves the walkthrough to `step`: the person's tap as their message, then Alfred's card. It reads where
 * the walkthrough is from the conversation itself, so a second tap changes nothing, and a tap on a card
 * that's no longer the newest is out of step. Both messages are keyed on the card they moved on from,
 * so two taps at once still save one move.
 */
export async function moveSetup(log: MessageLog, ownerId: string, step: SetupMove): Promise<"moved" | "already" | "out_of_step"> {
  const recent = await log.listRecent(ownerId, RECENT);
  const card = recent.findLast((message) => message.setupGuide);
  const at = card?.setupGuide?.step ?? null;
  if (at === step) return "already";
  const move = MOVES[step];
  if (move.after !== "anywhere" && at !== move.after) return "out_of_step";
  const clientId = `setup_${step}_${(card ?? recent.at(-1))?.id ?? "start"}`;
  const from = (body: string, role: ChatMessageRecord["role"], key = clientId) => ({ ownerId, role, channel: "web" as const, body, clientId: key, intent: SETUP_INTENT });
  const said = move.said(at);
  if (said) await log.append(from(said, "user"));
  if (move.before) await log.append(from(move.before, "assistant", `${clientId}_before`));
  await log.append({ ...from(move.text, "assistant"), setupGuide: { step } });
  return "moved";
}

export const SETUP_WORKING = "You’re all set. I’ll log your payments automatically as their texts arrive.";
export const SETUP_QUIET = "I haven’t heard from your automation yet. It may not be on.";
/** How long after Done Alfred waits for the automation before saying it may not be on. */
export const SETUP_QUIET_AFTER_MS = 24 * 60 * 60 * 1000;

/** Done is the newest card, and nothing has answered it yet: no word from the automation, no nudge. */
function waitingDone(recent: ChatMessageRecord[]): ChatMessageRecord | null {
  const card = recent.findLast((message) => message.setupGuide);
  if (card?.setupGuide?.step !== "done") return null;
  const answered = recent.some((message) => message.clientId === `setup_working_${card.id}` || message.clientId === `setup_quiet_${card.id}`);
  return answered ? null : card;
}

/**
 * A text came through the automation. If the walkthrough is waiting at Done, Alfred says it's on, once
 * for that Done.
 */
export async function confirmSetupWorking(log: MessageLog, ownerId: string): Promise<void> {
  const card = waitingDone(await log.listRecent(ownerId, RECENT));
  if (!card) return;
  await log.append({ ownerId, role: "assistant", channel: "web", body: SETUP_WORKING, clientId: `setup_working_${card.id}`, intent: SETUP_INTENT });
}

/**
 * A day after Done with nothing from the automation, Alfred says it may not be on and puts the last step
 * back. Worked out from the conversation Chat just read, so a normal load costs nothing more. Returns
 * whether it posted, so the caller reads the conversation again.
 */
export async function nudgeSetupIfQuiet(log: MessageLog, ownerId: string, recent: ChatMessageRecord[], now: Date): Promise<boolean> {
  const card = waitingDone(recent);
  if (!card || now.getTime() - new Date(card.createdAt).getTime() < SETUP_QUIET_AFTER_MS) return false;
  const clientId = `setup_quiet_${card.id}`;
  const from = { ownerId, role: "assistant" as const, channel: "web" as const, intent: SETUP_INTENT };
  await log.append({ ...from, body: SETUP_QUIET, clientId: `${clientId}_before` });
  await log.append({ ...from, body: MOVES.automation.text, clientId, setupGuide: { step: "automation" } });
  return true;
}

/**
 * Set while the walkthrough in Chat waits at Link. The shortcut always opens Alfred's setup screen once it
 * has the key, so that screen sends them back to Chat instead while this is set.
 */
export const SETUP_IN_CHAT_COOKIE = "alfred-texts-setup";
