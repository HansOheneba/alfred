import type { BankStore } from "@/lib/bank/store";
import { DASHBOARD_URL, type UserProfile } from "@/lib/config";
import { exampleSpend } from "@/lib/finance/example-money";
import { bankImportOn } from "@/lib/web/bank-flag";

/**
 * The first thing a new person hears, and the only message that says "good to
 * meet you": who Alfred is, what to say next, and the step that saves typing.
 * Someone with payments already waiting is offered those straight away.
 * Examples are in their own currency; nothing assumes a country.
 */
export async function welcomeFor(profile: UserProfile, bank: BankStore | null | undefined): Promise<string> {
  const name = profile.preferredName.trim().split(/\s+/)[0] ?? "";
  const messages = bank ? await bank.listMessages(profile.profileId) : [];
  const waiting = messages.filter((item) => item.status === "needs_label").length;
  const lines = [
    `${name ? `Hi ${name}, good to meet you.` : "Good to meet you."} I'm Alfred. I keep track of what you spend and earn, and the people in it: who owes you, who you owe, and who chipped in.`,
  ];
  if (messages.length === 0) {
    const bankTip = bankImportOn() ? ` To save typing, connect your bank texts in Settings → Bank messages at ${DASHBOARD_URL}/settings. It takes about two minutes.` : "";
    lines.push(`Just tell me what you spent, like "${exampleSpend(profile.currency)}".${bankTip}`);
  } else if (waiting > 0) {
    lines.push(`${waiting === 1 ? "One payment from your texts is" : `${waiting} payments from your texts are`} waiting for you to tell me what ${waiting === 1 ? "it was" : "they were"}. Say "ask" and I'll go through them.`);
  }
  lines.push(`You can talk to me normally: "who owes me?", "what's left this month?", or "Sam is my brother" so I remember him.`);
  return lines.join("\n\n");
}
