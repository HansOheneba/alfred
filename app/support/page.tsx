import type { Metadata } from "next";

import { ContactLink, LegalPage, type LegalSection } from "@/app/beta/legal";

export const metadata: Metadata = {
  title: "Alfred · Support",
  description: "Help with Alfred, and how to reach the people who make it.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "Contact us",
    body: <p>Email <ContactLink />, or open Settings in Alfred and tap Help and feedback. You can add screenshots there. Please don’t send passwords or sign-in codes. We’ll never ask for them.</p>,
  },
  {
    title: "I can’t sign in",
    body: (
      <ul>
        <li>Check that you’re using the email you signed up with.</li>
        <li>If your code hasn’t arrived, look in your spam folder, then ask for a new one. Only the newest code works.</li>
        <li>If you forgot your password, sign in with an email code instead.</li>
      </ul>
    ),
  },
  {
    title: "Alfred got a payment wrong",
    body: <p>Tell Alfred in chat, like “that was 45, not 54”. You can also open the payment in Activity to change or delete it.</p>,
  },
  {
    title: "My payment texts aren’t being logged",
    body: (
      <ul>
        <li>On your iPhone, open Settings in Alfred and tap Automated logging. It says whether it’s working and how to fix it.</li>
        <li>Alfred skips codes, balance-only texts and messages from people.</li>
        <li>Some banks’ texts may not be understood yet. Email us the bank’s name and we’ll look into it.</li>
      </ul>
    ),
  },
  {
    title: "Does Alfred connect to my bank?",
    body: <p>No. Alfred never asks for your bank login and can’t move your money. It knows what you tell it, and the payment texts you choose to share.</p>,
  },
  {
    title: "Download or delete my data",
    body: (
      <p>
        In the iPhone app, open Settings and tap your name. You can download your data, delete it, or close your account for good. The <a href="/privacy">Privacy Policy</a> explains what Alfred keeps.
      </p>
    ),
  },
];

export default function SupportPage() {
  return <LegalPage title="Support" intro={<p>Quick answers, and how to reach us.</p>} sections={SECTIONS} />;
}
