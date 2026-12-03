import type { Metadata } from "next";

import { ContactLink, LEGAL_UPDATED, LegalPage, OPERATOR, type LegalSection } from "@/app/beta/legal";

export const metadata: Metadata = {
  title: "Alfred · Terms",
  description: "The terms for using Alfred during its closed beta.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "The beta",
    body: (
      <>
        <p>Alfred is in a closed beta. You need an invite to make an account, and it’s free while the beta lasts.</p>
        <p>Because it’s a beta, things will change. Features may be added, changed or taken away, and Alfred may sometimes be slow or unavailable. We may end the beta. If we do, we’ll tell you first and give you time to download your payments.</p>
        <p>We won’t charge you for anything without asking you first.</p>
      </>
    ),
  },
  {
    title: "Your account",
    body: (
      <ul>
        <li>You need to be 16 or over.</li>
        <li>Use an email address you can get into. It’s how you sign in.</li>
        <li>An account is for one person. Keep your sign-in to yourself, and tell us if you think someone else has used it.</li>
      </ul>
    ),
  },
  {
    title: "What Alfred is, and isn’t",
    body: (
      <>
        <p>Alfred helps you keep track of what you spend, what comes in and where it goes. It doesn’t move money, pay bills or connect to your bank.</p>
        <p>Alfred isn’t financial advice. Its suggestions, like a budget amount, are based only on what you’ve told it.</p>
        <p>Alfred can misread a message or get a number wrong. Check anything that matters before you rely on it, and correct it in the app when it’s wrong.</p>
      </>
    ),
  },
  {
    title: "Your data",
    body: <p>What you log is yours. You let {OPERATOR} store it and process it only to run Alfred for you, as the <a href="/privacy">Privacy page</a> explains. You can download your payments or delete your data from Settings at any time.</p>,
  },
  {
    title: "Using Alfred fairly",
    body: (
      <>
        <p>Don’t use Alfred to:</p>
        <ul>
          <li>break the law or help someone else break it</li>
          <li>get into another person’s account or data</li>
          <li>overload, attack or copy the service, or get around its limits</li>
          <li>make Alfred produce anything harmful or abusive</li>
        </ul>
      </>
    ),
  },
  {
    title: "Stopping",
    body: (
      <>
        <p>You can stop using Alfred whenever you like. Delete your data from Settings, or email <ContactLink /> to close your account.</p>
        <p>We may pause or close an account that breaks these terms. Unless it’s urgent or the law stops us, we’ll tell you why and give you a chance to download your payments first.</p>
      </>
    ),
  },
  {
    title: "Our responsibility",
    body: (
      <>
        <p>We work hard to keep Alfred accurate and running, but during the beta it’s offered as it is, without promises that it will always work or always be right.</p>
        <p>As far as the law allows, {OPERATOR} isn’t responsible for losses that come from relying on Alfred’s numbers or suggestions, or from Alfred being unavailable. Nothing here takes away rights you have by law.</p>
      </>
    ),
  },
  {
    title: "Changes to these terms",
    body: <p>If we change these terms, we’ll update this page and the date at the top. For bigger changes, we’ll tell you in the app or by email before they apply. If you keep using Alfred after that, the new terms apply.</p>,
  },
  {
    title: "Questions",
    body: <p>Email <ContactLink />.</p>,
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      updated={LEGAL_UPDATED}
      intro={<p>These terms are the agreement between you and {OPERATOR}, who run Alfred. By using Alfred, you accept them.</p>}
      sections={SECTIONS}
    />
  );
}
