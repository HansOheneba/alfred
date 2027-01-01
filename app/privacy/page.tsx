import type { Metadata } from "next";

import { ContactLink, LEGAL_UPDATED, LegalPage, OPERATOR, OPERATOR_BRAND, type LegalSection } from "@/app/beta/legal";

export const metadata: Metadata = {
  title: "Alfred · Privacy Policy",
  description: "How Alfred collects, uses and protects personal data.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "1. Personal Data We Collect",
    body: (
      <>
        <p>We collect the following categories of personal data:</p>
        <ol>
          <li><b>Account Data</b>: identifiers and contact details, sign-in credentials, and records of your acceptance of our terms;</li>
          <li><b>Financial Records</b>: income, spending, budgets, goals and other financial information that you provide, or that is derived from what you provide;</li>
          <li><b>Content</b>: messages, images and feedback you submit, including information about other people that you choose to include;</li>
          <li><b>Payment Messages</b>: where you enable automated logging, bank and mobile money messages that record a transaction; and</li>
          <li><b>Device and Usage Data</b>: preferences, notification identifiers, and limited technical and usage information.</li>
        </ol>
        <p>We do not request your bank sign-in details. Images submitted in chat are processed to extract information and are not retained on our servers. A copy may remain on your device until you sign out.</p>
      </>
    ),
  },
  {
    title: "2. How We Use Personal Data",
    body: (
      <>
        <p>We process personal data to:</p>
        <ol>
          <li>provide, maintain and support the Service;</li>
          <li>interpret your Content and Payment Messages and generate responses by automated means, as described in Section 3;</li>
          <li>send service communications and, subject to your preferences, news about the Service;</li>
          <li>protect the security and integrity of the Service; and</li>
          <li>comply with legal obligations.</li>
        </ol>
        <p>We do so where necessary to perform our agreement with you, with your consent, for our legitimate interests in operating and securing the Service, or as required by law. Where we rely on consent, you may withdraw it at any time.</p>
      </>
    ),
  },
  {
    title: "3. Artificial Intelligence",
    body: <p>The Service relies on Claude, an artificial intelligence model supplied by Anthropic. Your Content, relevant Account Data and Financial Records and, where automated logging is enabled, certain Payment Messages are transmitted to Anthropic to generate responses. The iPhone application requests your permission beforehand, and you may withdraw it in Settings. Output may be inaccurate and should be verified.</p>,
  },
  {
    title: "4. Disclosure of Personal Data",
    body: (
      <>
        <p>We do not sell personal data or use it for third-party advertising. We disclose it only:</p>
        <ol>
          <li>to service providers that process it on our behalf, as identified in our <a href="/privacy/providers">Service Provider List</a>;</li>
          <li>to sign-in and notification services that you choose to use; and</li>
          <li>where required by law, or to establish, exercise or defend legal claims.</li>
        </ol>
        <p>Authorised personnel may access personal data where necessary to provide support you request, administer the Service or comply with the law.</p>
      </>
    ),
  },
  {
    title: "5. International Transfers",
    body: <p>Personal data may be processed outside your country of residence, including in Ireland and the United States, subject to the safeguards required by applicable law.</p>,
  },
  {
    title: "6. Retention",
    body: <p>We retain personal data until you delete it or close your account, unless the law requires a longer period. Waitlist details are retained until you ask us to remove them. Residual copies may persist for a limited period in backups and logs. We may retain usage statistics that do not identify you.</p>,
  },
  {
    title: "7. Your Rights",
    body: <p>You may access, correct, export or delete your data, or close your account, in Settings. Subject to applicable law, you may also object to or restrict processing, withdraw consent, and complain to your data protection authority, which in Ghana is the Data Protection Commission. We respond to requests within 30 days.</p>,
  },
  {
    title: "8. Security",
    body: <p>We apply technical and organisational measures designed to protect personal data. No system is completely secure. We will notify you and the relevant authority of a breach where the law requires it.</p>,
  },
  {
    title: "9. Cookies",
    body: <p>We use only cookies and similar storage that are necessary to operate the Service and remember your preferences.</p>,
  },
  {
    title: "10. Children",
    body: <p>The Service is not directed to persons under 16, and we delete data that we learn relates to them.</p>,
  },
  {
    title: "11. Changes",
    body: <p>We may amend this Policy by posting a revised version with a new date. We will give prior notice of material changes in the Service or by email.</p>,
  },
  {
    title: "12. Contact",
    body: <p>{OPERATOR}, <ContactLink />.</p>,
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated={LEGAL_UPDATED}
      intro={<p>This Privacy Policy explains how {OPERATOR} (“{OPERATOR_BRAND}”, “we”, “us”) collects, uses, discloses and retains personal data in connection with the Alfred website, applications and related services (the “Service”). It should be read together with our <a href="/terms">Terms</a>.</p>}
      sections={SECTIONS}
    />
  );
}
