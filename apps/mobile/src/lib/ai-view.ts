import type { SFSymbol } from 'expo-symbols';

/** Raise this when Claude starts getting something new, so everyone is asked again. */
export const AI_PERMISSION = '2026-12-30';

export const AI_TITLE = 'Alfred uses an AI';
export const AI_TEXT = 'To understand you and write replies, Alfred shares some of your data with Claude, made by Anthropic in the USA. It gets:';

export const AI_GETS: readonly { icon: SFSymbol; title: string; detail: string }[] = [
  { icon: 'bubble.left', title: 'Your chats with Alfred', detail: 'What you type, and your recent messages.' },
  { icon: 'photo', title: 'Photos you send', detail: 'Like receipts and screenshots.' },
  { icon: 'list.bullet', title: 'Records that help it answer', detail: 'Like your name, payments, budgets, goals and people you mention.' },
  { icon: 'text.bubble', title: 'Some payment texts', detail: 'Only if you turn on automated logging, and only ones Alfred can’t read by itself.' },
];

export const agreed = (kept: string | null) => kept === AI_PERMISSION;
