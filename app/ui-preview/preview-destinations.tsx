"use client";

import Link from "next/link";
import { buttonClassName } from "@/app/components/button-styles";

import { Card } from "@/app/components/ui";
import { AccountsPreview } from "./accounts-preview";

import { PreviewFrame } from "./preview-screen";
import { ChatPreview } from "./chat-preview";

export type PreviewDestinationSection = "chat" | "accounts" | "review" | "settings";

const SETTINGS = [
  ["Profile", "Alex · GHS · Africa/Accra"],
  ["Alfred's replies", "Response preferences"],
  ["Budgets", "Food, Transport and Personal"],
  ["Savings goals", "Emergency fund and December trip"],
  ["Reminders", "Scheduled reminders"],
  ["Telegram", "Telegram connection"],
  ["Bank messages", "GCB card and MoMo snapshots"],
  ["App & look", "Use the appearance control in the top bar"],
  ["Data & privacy", "Use Hide amounts to mask figures"],
] as const;

function SettingsPreview() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-7 sm:px-8">
      <div><h1 className="text-2xl font-semibold tracking-tight">Settings</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Read-only preview of the existing settings categories. Account connections and saved preferences are not connected here.</p></div>
      <Card title="Your settings">
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">{SETTINGS.map(([label, value]) => <div key={label}><dt className="text-sm font-medium text-ink">{label}</dt><dd className="mt-1 text-xs leading-5 text-muted">{value}</dd></div>)}</dl>
      </Card>
      <p className="text-xs leading-5 text-muted">Synthetic data only. The app&apos;s existing Settings screen and authentication are unchanged.</p>
      <Link href="/ui-preview" className={buttonClassName({ variant: "ghost", size: "sm", className: "self-start" })}>Back to Overview</Link>
    </div>
  );
}

export function PreviewDestination({ section }: { section: PreviewDestinationSection }) {
  return (
    <PreviewFrame section={section}>
      {section === "chat" ? <ChatPreview /> : section === "settings" ? <SettingsPreview /> : <AccountsPreview />}
    </PreviewFrame>
  );
}
