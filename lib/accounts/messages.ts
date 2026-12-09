import { readUpdates, type Update } from "@/lib/whats-new";
import type { SaveReceipt } from "@/lib/finance/action-router";
import type { DrawnChart } from "@/lib/finance/charts";
import type { MonthCard } from "@/lib/finance/month-card";
import type { MilestoneNote } from "@/lib/milestones/progress";
import type { WeeklyLetterCard } from "@/lib/reminders/comeback";
import type { AnnouncementId } from "@/lib/announcements/catalog";
import type { SetupGuide } from "@/lib/onboarding/chat-setup";

export type ChatChannel = "web" | "telegram";

export function isPaymentNoticeIntent(intent: string | null | undefined): boolean {
  return intent === "automation:incoming-payment" || intent === "automation:outgoing-payment";
}

export type ChatChart =
  | { kind: "categories"; currency: string; items: { label: string; minor: number }[] }
  | { kind: "daily"; currency: string; items: { label: string; minor: number }[] }
  | DrawnChart
  | MonthCard;

export type ChatMessageRecord = {
  id: string;
  role: "user" | "assistant";
  body: string;
  channel: ChatChannel;
  createdAt: string;
  clientId: string | null;
  /** The action behind an assistant reply, such as get_insights or chat:other. */
  intent?: string | null;
  chart?: ChatChart | null;
  /** A server-observed financial write, never inferred from the model's action or reply. */
  ledgerChanged?: boolean;
  paymentNotice?: {bankMessageId:string;requiresPurpose:boolean};
  newTopic?: boolean;
  /** Each payment this reply's turn wrote, read back from the write. */
  receipts?: SaveReceipt[];
  /** A picture they sent from Chat, kept privately and shown in their bubble (GET /api/chat/image/<clientId>). */
  image?: true;
  /** Alfred offering a limit from their real spending, with Set it and Change under it. */
  budgetOffer?: BudgetOfferNote;
  /** After "Nothing to log": whether today's later check-ins should still come. */
  checkinAsk?: { date: string; slots: ("morning" | "commute" | "evening")[] };
  /** The Sunday letter: its card, or the "start fresh" question with Yes, start Monday under it. */
  weekly?: WeeklyNote;
  /** "Something new": Alfred telling them about a feature, with Set it up and Not now under it. */
  announcement?: AnnouncementId;
  /** Milestones: this week's progress, or the weekly goal reached, after a check-in. */
  milestone?: MilestoneNote;
  /** A post the team sent from the back office: an announcement or a What's new, in a card. */
  teamAnnouncement?: TeamAnnouncementNote;
  /** One card of setting up automated logging in Chat. */
  setupGuide?: SetupGuide;
  /** Money moved between two of the person's own accounts, shown as one card. */
  moved?: MovedCard;
  /** A payment read from a bank or mobile money text, shown as a notice instead of a message from Alfred. */
  notice?: PaymentNotice;
};

/** Where the text came from, when the money moved, which way and with whom. */
/** `between`: one side of money moving between the person's own accounts, its other side not among the texts. */
export type PaymentNotice = { source: string; direction: "in" | "out"; amount: string; currency: string; party: string | null; at: string; fee?: string; hold?: true; pending?: true; between?: true };

/** Where the money left and where it arrived, with the sender's fee when there was one. */
export type MovedCard = { amount: string; currency: string; from: { name: string; source: string }; to: { name: string; source: string }; fee?: string };

/** gotIt once they've tapped Got it, so the button goes; updates when it's a What's new. */
export type TeamAnnouncementNote = { title: string; gotIt?: true; updates?: Update[] };

/** A team post read back from a stored message's meta, or nothing if it isn't one. */
export function teamAnnouncementNote(meta: { title?: unknown; gotIt?: unknown; updates?: unknown } | undefined): TeamAnnouncementNote | undefined {
  if (typeof meta?.title !== "string") return undefined;
  const updates = readUpdates(meta.updates);
  return { title: meta.title, ...(meta.gotIt === true ? { gotIt: true as const } : {}), ...(updates.length ? { updates } : {}) };
}

export type WeeklyNote = { card: WeeklyLetterCard } | { fresh: true };

/** A limit offered in chat: the category, and the clean monthly amount in minor units. */
export type BudgetOfferNote = { category: string; minor: number; currency: string };

export type NewChatMessage = {
  ownerId: string;
  role: "user" | "assistant";
  body: string;
  channel: ChatChannel;
  clientId?: string | null;
  intent?: string | null;
  chart?: ChatChart | null;
  ledgerChanged?: boolean;
  paymentNotice?: ChatMessageRecord["paymentNotice"];
  newTopic?: boolean;
  receipts?: SaveReceipt[];
  image?: true;
  budgetOffer?: BudgetOfferNote;
  checkinAsk?: ChatMessageRecord["checkinAsk"];
  weekly?: WeeklyNote;
  announcement?: AnnouncementId;
  setupGuide?: SetupGuide;
  milestone?: MilestoneNote;
};

export interface MessageLog {
  listRecent(ownerId: string, limit: number): Promise<ChatMessageRecord[]>;
  listByClientId(ownerId: string, clientId: string): Promise<ChatMessageRecord[]>;
  append(message: NewChatMessage): Promise<ChatMessageRecord>;
}

const CLIENT_ID = /^[A-Za-z0-9_-]{8,80}$/;

export function isClientMessageId(value: string): boolean {
  return CLIENT_ID.test(value);
}

/**
 * Claim key for one web submission. The offset keeps it above Telegram update
 * ids and below studio ids based on Date.now() * 1000.
 */
export function clientTurnUpdateId(clientId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < clientId.length; index += 1) {
    hash ^= clientId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) + 1_000_000_000_000;
}

export class MemoryMessageLog implements MessageLog {
  private readonly rows: (ChatMessageRecord & { ownerId: string })[] = [];

  async listRecent(ownerId: string, limit: number): Promise<ChatMessageRecord[]> {
    return this.rows
      .filter((row) => row.ownerId === ownerId)
      .slice(-limit)
      .map((row) => this.publicRow(row));
  }

  async listByClientId(ownerId: string, clientId: string): Promise<ChatMessageRecord[]> {
    return this.rows
      .filter((row) => row.ownerId === ownerId && row.clientId === clientId)
      .map((row) => this.publicRow(row));
  }

  async append(message: NewChatMessage): Promise<ChatMessageRecord> {
    const clientId = message.clientId ?? null;
    if (clientId) {
      const existing = this.rows.find(
        (row) => row.ownerId === message.ownerId && row.clientId === clientId && row.role === message.role,
      );
      // A retried picture that's now been read keeps its words: the fuller copy of the same message wins.
      if (existing && message.body.startsWith(`${existing.body}\n`)) existing.body = message.body;
      if (existing) return this.publicRow(existing);
    }
    const row = {
      id: `mem-${this.rows.length + 1}`,
      ownerId: message.ownerId,
      role: message.role,
      body: message.body,
      channel: message.channel,
      clientId,
      createdAt: new Date(this.rows.length).toISOString(),
      intent: message.intent ?? null,
      chart: message.chart ?? null,
      ledgerChanged: message.ledgerChanged,
      paymentNotice: message.paymentNotice,
      newTopic: message.newTopic,
      receipts: message.receipts?.length ? message.receipts : undefined,
      ...(message.image ? { image: true as const } : {}),
      budgetOffer: message.budgetOffer,
      checkinAsk: message.checkinAsk,
      weekly: message.weekly,
      announcement: message.announcement,
      setupGuide: message.setupGuide,
      milestone: message.milestone,
    };
    this.rows.push(row);
    return this.publicRow(row);
  }

  private publicRow(row: ChatMessageRecord): ChatMessageRecord {
    return {
      id: row.id,
      role: row.role,
      body: row.body,
      channel: row.channel,
      createdAt: row.createdAt,
      clientId: row.clientId,
      intent: row.intent ?? null,
      chart: row.chart ?? null,
      ledgerChanged: row.ledgerChanged,
      paymentNotice: row.paymentNotice,
      newTopic: row.newTopic,
      ...(row.receipts?.length ? { receipts: row.receipts } : {}),
      ...(row.image ? { image: true as const } : {}),
      budgetOffer: row.budgetOffer,
      ...(row.checkinAsk ? { checkinAsk: row.checkinAsk } : {}),
      ...(row.weekly ? { weekly: row.weekly } : {}),
      ...(row.announcement ? { announcement: row.announcement } : {}),
      ...(row.setupGuide ? { setupGuide: row.setupGuide } : {}),
      ...(row.milestone ? { milestone: row.milestone } : {}),
    };
  }
}
