import type { Metadata } from "next";

import { LEGAL_UPDATED, LegalPage, type LegalSection } from "@/app/beta/legal";

export const metadata: Metadata = {
  title: "Alfred · Service Provider List",
  description: "The service providers that process personal data for Alfred.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "Providers acting on our behalf",
    body: (
      <ul>
        <li><b>Supabase</b>: database and account storage. Ireland.</li>
        <li><b>Vercel</b>: application hosting. Ireland.</li>
        <li><b>Anthropic</b>: artificial intelligence processing. United States.</li>
        <li><b>Resend</b>: email delivery. United States.</li>
        <li><b>GitHub</b>: encrypted backup storage. United States.</li>
      </ul>
    ),
  },
  {
    title: "Services you choose to use",
    body: (
      <ul>
        <li><b>Google</b>: sign-in, where you select it.</li>
        <li><b>Apple, or your browser’s provider</b>: delivery of notifications, where you enable them. Notifications may include amounts and message content.</li>
      </ul>
    ),
  },
];

export default function ProvidersPage() {
  return (
    <LegalPage
      title="Service Provider List"
      updated={LEGAL_UPDATED}
      intro={<p>This list forms part of our <a href="/privacy">Privacy Policy</a>.</p>}
      sections={SECTIONS}
    />
  );
}
