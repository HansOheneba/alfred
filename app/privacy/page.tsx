import type { Metadata } from "next";

import { ContactLink, LEGAL_UPDATED, LegalPage, OPERATOR, type LegalSection } from "@/app/beta/legal";

export const metadata: Metadata = {
  title: "Alfred · Privacy",
  description: "What Alfred keeps and how to download or delete your data.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "What Alfred keeps",
    body: (
      <ul>
        <li><b>Your account.</b> Your email address, and your password if you set one. If you sign in with Google, the name and email on your Google account.</li>
        <li><b>What you tell Alfred when you start.</b> Your name, currency and time zone, roughly what you earn, where you keep your money and what you’re saving for.</li>
        <li><b>Your chats with Alfred, and what they become.</b> Payments, money in, budgets, categories, goals, bills, investments, the people you mention, and short notes Alfred keeps about you so its answers fit.</li>
        <li><b>Photos you send in chat on the web.</b> A small copy, so you can still see it in the chat later. It goes when you clear the chat, delete your data or close your account.</li>
        <li><b>Your payment texts, only if you turn on automated logging.</b> The bank and mobile money texts that record a payment, and what Alfred reads from them. Your iPhone checks each text first and leaves out codes and private messages.</li>
        <li><b>Your reminders and notifications.</b> When you want check-ins, the devices you turn notifications on for, and whether you get news emails. Now and then the team sends news about Alfred, in Chat, by email, or as a notification if you’ve turned those on.</li>
        <li><b>Feedback you send.</b> What you write, up to three screenshots, and which browser you used.</li>
        <li><b>When you agreed to these pages.</b> The day you made your account and which version of this page and the Terms you agreed to.</li>
        <li><b>The waitlist.</b> If you join it, your email and the day you joined.</li>
      </ul>
    ),
  },
  {
    title: "What Alfred doesn’t do",
    body: (
      <ul>
        <li>It never asks for your bank login and doesn’t connect to your bank or mobile money accounts. It only knows what you tell it, and the payment texts you choose to share.</li>
        <li>Photos you send in the iPhone app are read once to pull out the details. The photo itself isn’t saved.</li>
        <li>There are no ads, no tracking cookies and no analytics tools, and your data is never sold.</li>
        <li>Your IP address isn’t stored. To stop people flooding the waitlist, Alfred keeps a short scrambled piece of it that can’t be turned back into the address.</li>
      </ul>
    ),
  },
  {
    title: "Who helps run Alfred",
    body: (
      <>
        <p>These companies handle your data for us, each only for its own job:</p>
        <ul>
          <li><b>Supabase</b> stores your account and everything in it, in Ireland.</li>
          <li><b>Vercel</b> runs the app, in Ireland.</li>
          <li><b>Anthropic</b>, in the USA. Its AI model, Claude, reads your messages and photos to write Alfred’s replies. It also gets records that help it answer, like your name, payments, budgets, goals and people you mention. If you turn on automated logging, it reads the payment texts Alfred can’t read by itself. The iPhone app asks before sharing anything with Claude, and you can stop in Settings.</li>
          <li><b>Resend</b>, a US company, sends Alfred’s emails: sign-in codes, invites, news about Alfred, and your feedback to our team.</li>
          <li><b>Google</b>, only if you sign in with Google. It tells us your name and email.</li>
          <li><b>Your phone or browser’s notification service</b>, only if you turn notifications on. Notifications can include amounts and what Alfred says to you.</li>
        </ul>
        <p>Because Anthropic and Resend are in the USA, some of your data is handled there.</p>
      </>
    ),
  },
  {
    title: "What our team sees",
    body: <p>A small team at {OPERATOR} can see the waitlist, feedback you send with its screenshots, and how often each account uses Alfred’s AI model. We don’t read your chats or records unless you ask us to help with something or the law requires it.</p>,
  },
  {
    title: "How long it’s kept",
    body: (
      <ul>
        <li>Your records, chats and feedback stay until you delete them or close your account.</li>
        <li>When you close your account, everything goes, including your feedback and screenshots. We keep only a count of how much the AI model was used, with nothing to link it back to you.</li>
        <li>Sign-in codes stop working after an hour.</li>
        <li>If you join the waitlist, your email stays on it until you ask us to remove it.</li>
        <li>The companies above can keep short-lived copies, like backups and error logs, for a little while before they’re wiped.</li>
      </ul>
    ),
  },
  {
    title: "What you can do",
    body: (
      <ul>
        <li><b>Download your data</b> from Settings: everything above, as spreadsheets.</li>
        <li><b>Change your details</b>, like your name, email, password or currency, in Settings.</li>
        <li><b>Stop news emails</b> with the link at the bottom of any of them, or in Settings under Notifications.</li>
        <li><b>Delete your data</b> from Settings. Every payment, budget, investment and chat goes for good. Your account and settings stay, so you can start fresh.</li>
        <li><b>Close your account</b> from your profile in Settings. Your account and everything in it go for good.</li>
        <li><b>Ask us anything</b> about your data, or come off the waitlist, by emailing <ContactLink />. We’ll reply within 30 days.</li>
      </ul>
    ),
  },
  {
    title: "Cookies",
    body: <p>Alfred only uses cookies and browser storage it needs to work: keeping you signed in, and remembering choices like dark mode and the screen you start on.</p>,
  },
  {
    title: "Age",
    body: <p>Alfred is for people 16 and over. If you think someone younger has an account, email us and we’ll delete it.</p>,
  },
  {
    title: "Changes to this page",
    body: <p>If we change what Alfred keeps, we’ll update this page and the date at the top. For bigger changes, we’ll tell you in the app or by email first.</p>,
  },
  {
    title: "Questions",
    body: <p>Email <ContactLink />.</p>,
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      updated={LEGAL_UPDATED}
      intro={<p>Alfred is a money tracker you talk to, run by {OPERATOR}. This page explains what Alfred keeps and what you can do about it.</p>}
      sections={SECTIONS}
    />
  );
}
