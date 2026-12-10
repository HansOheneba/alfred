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
  intent?: string | null;
  chart?: ChatChart | null;
  ledgerChanged?: boolean;
  paymentNotice?: {bankMessageId:string;requiresPurpose:boolean};
  newTopic?: boolean;
  receipts?: SaveReceipt[];
  image?: true;
  budgetOffer?: BudgetOfferNote;
  checkinAsk?: { date: string; slots: ("morning" | "commute" | "evening")[] };
  weekly?: WeeklyNote;
  announcement?: AnnouncementId;
  milestone?: MilestoneNote;
  teamAnnouncement?: TeamAnnouncementNote;
  setupGuide?: SetupGuide;
  moved?: MovedCard;
  notice?: PaymentNotice;
};

export type PaymentNotice = { source: string; direction: "in" | "out"; amount: string; currency: string; party: string | null; at: string; fee?: string; hold?: true; pending?: true; between?: true };

export type MovedCard = { amount: string; currency: string; from: { name: string; source: string }; to: { name: string; source: string }; fee?: string };

export type TeamAnnouncementNote = { title: string; gotIt?: true; updates?: Update[] };

export function teamAnnouncementNote(meta: { title?: unknown; gotIt?: unknown; updates?: unknown } | undefined): TeamAnnouncementNote | undefined {
  if (typeof meta?.title !== "string") return undefined;
  const updates = readUpdates(meta.updates);
  return { title: meta.title, ...(meta.gotIt === true ? { gotIt: true as const } : {}), ...(updates.length ? { updates } : {}) };
}

export type WeeklyNote = { card: WeeklyLetterCard } | { fresh: true };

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
