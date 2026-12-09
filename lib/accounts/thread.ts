import type { ChatChoice } from "@/lib/accounts/chat-choices";
import type { ChatChannel, ChatChart, ChatMessageRecord } from "@/lib/accounts/messages";

export type ThreadMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  channel: ChatChannel;
  createdAt: string;
  clientId: string | null;
  actionId?: string | null;
  settled?: boolean;
  /** Alfred asked Yes or No here and the card ran out unanswered, so nothing was saved. */
  cardExpired?: boolean;
  status?: "sending" | "sent" | "failed";
  chart?: ChatChart | null;
  paymentNotice?: ChatMessageRecord["paymentNotice"];
  newTopic?: boolean;
  receipts?: ChatMessageRecord["receipts"];
  /** Their picture, shown in place of its words. */
  image?: true;
  /** Every payment on the saved line has since been undone or removed, so the line says so. */
  receiptsGone?: boolean;
  /** A limit Alfred offered; open while it can still be set from here. */
  budgetOffer?: ChatMessageRecord["budgetOffer"] & { open: boolean };
  /** Alfred asking whether today's later check-ins should still come. */
  checkinAsk?: ChatMessageRecord["checkinAsk"];
  weekly?: ChatMessageRecord["weekly"];
  /** "Something new": open until they answer it here or on Home. */
  announcement?: { id: NonNullable<ChatMessageRecord["announcement"]>; open: boolean };
  milestone?: ChatMessageRecord["milestone"];
  teamAnnouncement?: ChatMessageRecord["teamAnnouncement"];
  setupGuide?: ChatMessageRecord["setupGuide"];
  moved?: ChatMessageRecord["moved"];
  notice?: ChatMessageRecord["notice"];
  /** A waiting automation card's own answer buttons. */
  choices?: ChatChoice[][];
};

export function toThreadMessage(record: ChatMessageRecord): ThreadMessage {
  return {
    id: record.id,
    role: record.role,
    text: record.body,
    channel: record.channel,
    createdAt: record.createdAt,
    clientId: record.clientId,
    status: "sent",
    chart: record.chart ?? null,
    paymentNotice: record.paymentNotice,
    newTopic: record.newTopic,
    ...(record.receipts?.length ? { receipts: record.receipts } : {}),
    ...(record.image ? { image: true as const } : {}),
    ...(record.checkinAsk ? { checkinAsk: record.checkinAsk } : {}),
    ...(record.weekly ? { weekly: record.weekly } : {}),
    ...(record.milestone ? { milestone: record.milestone } : {}),
    ...(record.teamAnnouncement ? { teamAnnouncement: record.teamAnnouncement } : {}),
    ...(record.setupGuide ? { setupGuide: record.setupGuide } : {}),
    ...(record.moved ? { moved: record.moved } : {}),
    ...(record.notice ? { notice: record.notice } : {}),
  };
}

/** Keep retries tied to the question originally shown, even after a new alert. */
export function paymentReplyContext(messages: ThreadMessage[], clientId?: string): ChatMessageRecord["paymentNotice"] {
  const original = clientId && messages.find((message) => message.role === "user" && message.clientId === clientId);
  if (original) return original.paymentNotice;
  return [...messages].reverse().find((message) => message.role === "assistant")?.paymentNotice;
}

export function threadKey(message: Pick<ThreadMessage, "id" | "role" | "clientId">): string {
  return message.clientId ? `${message.role}:${message.clientId}` : message.id;
}

export function compareThread(left: ThreadMessage, right: ThreadMessage): number {
  const byTime = left.createdAt.localeCompare(right.createdAt);
  if (byTime !== 0) return byTime;
  if (left.clientId && left.clientId === right.clientId && left.role !== right.role) {
    return left.role === "user" ? -1 : 1;
  }
  return left.id.localeCompare(right.id);
}

/**
 * A payment notice the server took back (the payment turned out to be one side
 * of a transfer) leaves the open thread too, so Chat never shows it as income
 * after Activity stopped counting it. Only notices inside the span the fresh
 * read covers can be judged missing.
 */
export function withoutRemovedNotices(current: ThreadMessage[], incoming: ThreadMessage[]): ThreadMessage[] {
  const oldest = incoming.reduce<string | null>((low, message) => (low === null || message.createdAt < low ? message.createdAt : low), null);
  if (oldest === null) return current;
  const present = new Set(incoming.map(threadKey));
  return current.filter((message) => !(message.role === "assistant" && message.clientId?.startsWith("bank_notice_") && message.createdAt >= oldest && !present.has(threadKey(message))));
}

export function mergeThread(current: ThreadMessage[], incoming: ThreadMessage[]): ThreadMessage[] {
  const merged = new Map<string, ThreadMessage>();
  for (const message of current) merged.set(threadKey(message), message);
  for (const message of incoming) {
    const key = threadKey(message);
    const previous = merged.get(key);
    if (!previous) {
      merged.set(key, { ...message, status: message.status ?? "sent" });
      continue;
    }
    const incomingStatus = message.status ?? "sent";
    merged.set(key, {
      ...previous,
      ...message,
      text: message.text || previous.text,
      actionId: message.cardExpired ? null : message.actionId ?? previous.actionId ?? null,
      chart: message.chart ?? previous.chart ?? null,
      settled: message.settled ?? previous.settled,
      status: previous.status === "failed" && incomingStatus === "sent" && message.role === "user" ? "failed" : incomingStatus,
      createdAt: message.createdAt || previous.createdAt,
    });
  }
  const rows = [...merged.values()].sort(compareThread);
  const answered = new Set(
    rows.filter((message) => message.role === "assistant" && message.clientId).map((message) => message.clientId),
  );
  return rows.map((message) =>
    message.role === "user" && message.status === "failed" && message.clientId && answered.has(message.clientId)
      ? { ...message, status: "sent" as const }
      : message,
  );
}
