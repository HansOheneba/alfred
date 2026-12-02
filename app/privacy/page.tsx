import type { Metadata } from "next";

import { ContactLink, LegalPage, OPERATOR, type LegalSection } from "@/app/beta/legal";

export const metadata: Metadata = {
  title: "Alfred · Privacy",
  description: "What Alfred keeps, who helps run it, and how to download or delete your data.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "What Alfred keeps",
    body: (
      <ul>
        <li><b>Your account.</b> Your email address, and your password if you set one. If you sign in with Google, the name and email on your Google account.</li>
        <li><b>What you tell Alfred when you start.</b> Your name, currency and time zone, roughly what you earn, where you keep your money and what you’re saving for.</li>
        <li><b>Your chats with Alfred, and what they become.</b> Payments, money in, budgets, categories, goals, bills, the people you mention, and short notes Alfred keeps about you so its answers fit.</li>
        <li><b>Your reminders and notifications.</b> When you want check-ins, and the devices you turn notifications on for.</li>
        <li><b>The waitlist.</b> If you join it, your email and the day you joined.</li>
      </ul>
    ),
  },
  {
    title: "What Alfred doesn’t do",
    body: (
      <ul>
        <li>It never asks for your bank login and doesn’t connect to your bank or mobile money accounts. It only knows what you tell it.</li>
        <li>Photos you send in chat are read once to pull out the details, then thrown away. The photo itself isn’t saved.</li>
        <li>There are no ads, no tracking cookies and no analytics tools, and your data is never sold.</li>
        <li>Your IP address isn’t stored. To stop people flooding the waitlist, Alfred keeps a short scrambled piece of it that can’t be turned back into the address.</li>
      </ul>
    ),
  },
  {
    title: "Who helps run Alfred",
    body: (
      <>
        <p>A few companies do part of the work. Each one only gets what it needs for its job.</p>
        <ul>
          <li><b>Supabase</b> stores your account and records, on servers in Ireland.</li>
          <li><b>Vercel</b> runs the app, also in Ireland, and keeps short-lived logs of errors and requests.</li>
          <li><b>Anthropic</b> runs Claude, the model that reads your messages and writes Alfred’s replies. Each message is sent with your recent chat and a summary of your month so the reply makes sense. Under Anthropic’s terms for businesses, this isn’t used to train its models.</li>
          <li><b>Resend</b> emails your sign-in codes.</li>
          <li><b>Apple, Google or Mozilla</b> deliver notifications to your device, depending on your browser. If you turn on message previews, a notification can show a payment or part of Alfred’s reply.</li>
          <li><b>Telegram</b>, only if you link your Telegram account to chat with Alfred there.</li>
        </ul>
        <p>To show amounts in other currencies, Alfred looks up exchange rates. Those lookups only include currency codes, nothing about you.</p>
      </>
    ),
  },
  {
    title: "How long it’s kept",
    body: (
      <>
        <p>Your records and chats stay until you delete them or close your account. Sign-in codes stop working after an hour. If you’re on the waitlist, your email stays there until you get your invite or ask us to remove it.</p>
        <p>After you delete something, copies can stay in our database backups for a short while before they’re overwritten.</p>
      </>
    ),
  },
  {
    title: "What you can do",
    body: (
      <ul>
        <li><b>Download your payments</b> as a spreadsheet from Settings.</li>
        <li><b>Change your details</b>, like your name, email, password or currency, in Settings.</li>
        <li><b>Delete your data</b> from Settings. Every payment, budget, investment and chat goes for good. Your account and settings stay, so you can start fresh.</li>
        <li><b>Close your account</b>, see everything we hold about you, or come off the waitlist by emailing <ContactLink />. We’ll reply within 30 days.</li>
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
    body: <p>If we change what Alfred keeps or who helps run it, we’ll update this page and the date at the top. For bigger changes, we’ll tell you in the app or by email first.</p>,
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
      updated="2 December 2026"
      intro={<p>Alfred is a money tracker you talk to, run by {OPERATOR}. This page explains what Alfred keeps, who helps run it, and what you can do about it.</p>}
      sections={SECTIONS}
    />
  );
}
