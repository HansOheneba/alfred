import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ChatDraftProvider } from "@/app/chat/chat-draft";
import { ChatPanel } from "@/app/chat/chat-panel";
import { ChatShell } from "@/app/chat/chat-shell";
import type { ThreadMessage } from "@/lib/accounts/thread";

const message = (id: string, role: ThreadMessage["role"], text: string, createdAt: string): ThreadMessage => ({ id, role, text, channel: "web", createdAt, clientId: null });

/** The Alfred tab with a made-up conversation, for checking it without signing in. Never in a production build. */
export default function AlfredStudy({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const fresh = (await searchParams).state === "new";
  const messages = fresh ? [] : [
    message("m1", "user", "bolt 48 and lunch at chop bar 96", "2026-11-29T09:12:00.000Z"),
    message("m2", "assistant", "Got it. I logged these two from MoMo:\n• Bolt, Transport, GHS 48.00\n• Chop Bar Osu, Eating out, GHS 96.00", "2026-11-29T09:12:30.000Z"),
    message("m3", "user", "how much have I spent on food this month?", "2026-11-29T18:40:00.000Z"),
    message("m4", "assistant", "GHS 1,890 on food so far. Groceries are most of it.", "2026-11-29T18:41:00.000Z"),
  ];
  return (
    <ChatDraftProvider>
      <ChatShell name="Ama">
        <ChatPanel ownerId="study" name="Ama" initialMessages={messages} financialsEmpty={false} />
      </ChatShell>
    </ChatDraftProvider>
  );
}
