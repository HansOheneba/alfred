import { useIsFocused } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

import { motionReduced } from '@/lib/accessibility';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { loadHistory, sendTurn } from '@/lib/chat';
import { createChat, type Chat, type ChatState } from '@/lib/chat-store';
import { useLive } from '@/lib/live';
import { useMarkOverviewStale } from '@/lib/overview';
import { keepThreadCopy, openThreadCopy } from '@/lib/thread-cache';
import { failed, succeeded } from '@/lib/write';

/** Coming back to the tab reads again only after this long; new messages arrive by themselves. */
const STALE_MS = 30_000;

const MOMENTS = { sent: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), saved: succeeded, failed };

/** The conversation, kept up to date while the app is on screen, and marked read while it's being looked at. */
export function useChat(atBottom: boolean): { chat: Chat; state: ChatState } {
  const ownerId = useAuth().session?.user.id ?? '';
  const ledgerChanged = useMarkOverviewStale();
  const { onScreen, unread, listen } = useLive();
  const focused = useIsFocused();
  const [chat] = useState(() =>
    createChat(
      {
        history: loadHistory,
        turn: sendTurn,
        send: async (path, method, body) => {
          const { ok, status } = await apiFetch(path, { method, body: JSON.stringify(body) });
          return { ok, status };
        },
        keep: (messages) => keepThreadCopy(ownerId, messages),
        ledgerChanged,
        feel: (moment) => MOMENTS[moment](),
        revealsWords: () => !motionReduced(),
        announce: (text) => AccessibilityInfo.announceForAccessibility(text),
      },
      openThreadCopy(ownerId),
    ),
  );
  const state = useSyncExternalStore(chat.subscribe, chat.getState);

  useEffect(() => chat.start(), [chat]);
  useEffect(() => {
    if (onScreen) void chat.refresh();
  }, [onScreen, chat]);
  useEffect(() => {
    if (focused) void chat.refreshIfOlderThan(STALE_MS);
  }, [focused, chat]);
  useEffect(() => listen((event) => (event.type === 'inserted' ? chat.inserted(event.id) : void chat.refresh())), [listen, chat]);

  const newest = state.messages.findLast((message) => message.role === 'assistant' && message.text.trim());
  const looking = focused && onScreen && state.fresh;
  useEffect(() => {
    if (looking) return () => unread.left();
  }, [looking, unread]);
  useEffect(() => {
    if (looking && atBottom && newest) void unread.seen(newest.id);
  }, [looking, atBottom, newest, unread]);

  return { chat, state };
}
