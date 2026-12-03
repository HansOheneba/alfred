"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";

import { redeemTeamCode, sendTeamCode, TEAM_PASS_COOKIE, TEAM_PASS_DAYS } from "@/lib/backoffice/team-pass";
import { readResendConfig } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { authCookieDomain } from "@/lib/web/cookie-domain";

export type SignInStep = { ok: true } | { ok: false; text: string };

const TRY_AGAIN = "That didn’t go through. Try again in a minute.";
const email = z.string().trim().email().max(320);

/** Sends a back-office code to a team member's email. Any email gets the same answer. */
export async function askForTeamCode(value: unknown): Promise<SignInStep> {
  const parsed = email.safeParse(value);
  if (!parsed.success) return { ok: false, text: "Enter a real email." };
  const resend = readResendConfig();
  if (!resend) return { ok: false, text: TRY_AGAIN };
  try {
    await sendTeamCode(getDatabaseSettings(), resend, parsed.data);
    return { ok: true };
  } catch (error) {
    logError("team_code_send", error);
    return { ok: false, text: TRY_AGAIN };
  }
}

/** Checks the code and, when it's right, leaves a pass on this device for months. */
export async function enterTeamCode(rawEmail: unknown, rawCode: unknown): Promise<SignInStep> {
  const parsed = z.tuple([email, z.string().regex(/^\d{6}$/)]).safeParse([rawEmail, rawCode]);
  if (!parsed.success) return { ok: false, text: "That code didn’t work." };
  let redeemed: { pass: string } | null;
  try {
    redeemed = await redeemTeamCode(getDatabaseSettings(), parsed.data[0], parsed.data[1]);
  } catch (error) {
    logError("team_code_check", error);
    return { ok: false, text: TRY_AGAIN };
  }
  if (!redeemed) return { ok: false, text: "That code didn’t work." };
  const sent = await headers();
  (await cookies()).set(TEAM_PASS_COOKIE, redeemed.pass, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TEAM_PASS_DAYS * 24 * 60 * 60,
    domain: authCookieDomain(sent.get("x-forwarded-host") ?? sent.get("host")),
  });
  return { ok: true };
}
