"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { sendAnnouncement } from "@/lib/backoffice/announcements";
import { BODY_MAX, CHANNELS, PEOPLE_MAX, TITLE_MAX } from "@/lib/backoffice/audience";
import { isFeedbackMark, type FeedbackMark } from "@/lib/backoffice/feedback";
import { DATA_SOURCES } from "@/lib/backoffice/sources";
import { announcementPreview } from "@/lib/email/announcement-template";
import { teamGate } from "@/lib/waitlist/team-gate";
import * as team from "@/lib/backoffice/team-action";
import { HEADING_MAX, LINE_MAX, UPDATE_ICONS, UPDATES_MAX, updatesText } from "@/lib/whats-new";

/**
 * The back office's buttons. Each one checks the team gate itself and logs who pressed it.
 * Pages bind the database (live or staging) as the first argument; it is checked again here
 * because a bound argument still arrives from the browser.
 */

export type ActionResult = { ok: true; text?: string } | { ok: false; text: string };

const source = z.enum(DATA_SOURCES);
const email = z.string().trim().toLowerCase().min(3).max(320);
const emails = z.array(email).min(1).max(500);
/** Typed by a teammate in Settings, so it has to look like an address. */
const typedEmail = z.string().trim().toLowerCase().max(320).pipe(z.email());
const mark = z.custom<FeedbackMark>(isFeedbackMark);
const id = z.string().uuid();
const note = z.string().trim().min(1).max(2000);
const limit = z.number().finite().min(0).max(100_000).transform((usd) => Math.round(usd * 100) / 100);

async function done(result: Promise<team.TeamResult<unknown>>): Promise<ActionResult> {
  const outcome = await result;
  if (!outcome.ok) return { ok: false, text: outcome.text };
  refresh();
  return { ok: true };
}

const invalid: ActionResult = { ok: false, text: team.TRY_AGAIN };

export async function letIn(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, email]).safeParse([from, value]);
  return parsed.success ? done(team.letInByEmail(...parsed.data)) : invalid;
}

export async function takeBack(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, email]).safeParse([from, value]);
  return parsed.success ? done(team.takeBack(...parsed.data)) : invalid;
}

export async function sendAgain(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, email]).safeParse([from, value]);
  return parsed.success ? done(team.sendAgain(...parsed.data)) : invalid;
}

export async function remind(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, email]).safeParse([from, value]);
  return parsed.success ? done(team.remind(...parsed.data)) : invalid;
}

export async function deleteAccount(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, email]).safeParse([from, value]);
  return parsed.success ? done(team.deleteAccount(...parsed.data)) : invalid;
}

export async function letInMany(from: unknown, values: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, emails]).safeParse([from, values]);
  return parsed.success ? done(team.letInMany(...parsed.data)) : invalid;
}

export async function decline(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, email]).safeParse([from, value]);
  return parsed.success ? done(team.declineOne(...parsed.data)) : invalid;
}

export async function declineMany(from: unknown, values: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, emails]).safeParse([from, values]);
  return parsed.success ? done(team.declineMany(...parsed.data)) : invalid;
}

export async function invite(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, typedEmail]).safeParse([from, value]);
  if (!parsed.success) return { ok: false, text: "That doesn’t look like an email address." };
  const outcome = await team.invite(...parsed.data);
  if (!outcome.ok) return { ok: false, text: outcome.text };
  refresh();
  const { email: invited, emailed } = outcome.value;
  return { ok: true, text: emailed ? `Invite sent to ${invited}.` : `${invited} is let in, but the invite email didn’t send.` };
}

export async function markFeedback(from: unknown, feedbackId: unknown, to: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, id, mark]).safeParse([from, feedbackId, to]);
  return parsed.success ? done(team.markFeedback(...parsed.data)) : invalid;
}

export async function addFeedbackNote(from: unknown, feedbackId: unknown, body: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, id, note]).safeParse([from, feedbackId, body]);
  return parsed.success ? done(team.addFeedbackNote(...parsed.data)) : invalid;
}

export async function setMonthlyLimit(from: unknown, usd: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, limit]).safeParse([from, usd]);
  return parsed.success ? done(team.setMonthlyLimit(...parsed.data)) : invalid;
}

/** What the team typed in New announcement, and how it goes out. Choose people needs at least one email. */
const draft = z.discriminatedUnion("audience", [
  z.object({ audience: z.enum(["everyone", "iphone", "android"]) }),
  z.object({ audience: z.literal("person"), emails: z.array(typedEmail).min(1).max(PEOPLE_MAX) }),
]).and(z.object({ title: z.string().trim().min(1).max(TITLE_MAX), body: z.string().trim().min(1).max(BODY_MAX), channel: z.enum(CHANNELS) }));

export async function announce(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, draft]).safeParse([from, value]);
  return parsed.success ? done(sendAnnouncement(...parsed.data)) : invalid;
}

/** A What's new: a title and its updates, each an icon, a heading and an optional line. It goes to everyone. */
const whatsNew = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX),
  updates: z.array(z.object({ icon: z.enum(UPDATE_ICONS), heading: z.string().trim().min(1).max(HEADING_MAX), line: z.string().trim().max(LINE_MAX) })).min(1).max(UPDATES_MAX),
  channel: z.enum(CHANNELS),
});

export async function postWhatsNew(from: unknown, value: unknown): Promise<ActionResult> {
  const parsed = z.tuple([source, whatsNew]).safeParse([from, value]);
  if (!parsed.success) return invalid;
  const [where, post] = parsed.data;
  return done(sendAnnouncement(where, { ...post, audience: "everyone", body: updatesText(post.updates) }));
}

/** A What's new's body is its updates as text, so it may run past an announcement's message. */
const updatesBodyMax = 3000;

/** What the preview's Email tab draws: what's typed so far, so anything may still be empty. */
const emailDraft = z.object({
  title: z.string().max(TITLE_MAX),
  body: z.string().max(updatesBodyMax),
  updates: z.array(z.object({ icon: z.enum(UPDATE_ICONS), heading: z.string().max(HEADING_MAX), line: z.string().max(LINE_MAX) })).max(UPDATES_MAX).optional(),
});

/** The email a draft would send, drawn for the preview. Nothing is sent or logged. */
export async function previewEmail(value: unknown): Promise<{ ok: true; html: string } | { ok: false }> {
  const parsed = emailDraft.safeParse(value);
  if (!parsed.success) return { ok: false };
  const access = await teamGate().catch(() => null);
  if (access?.kind !== "member") return { ok: false };
  return { ok: true, html: await announcementPreview(parsed.data) };
}
