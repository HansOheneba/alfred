import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { askForAi } from '@/lib/ai-permission';
import { apiFetch } from '@/lib/api';
import { sendTurn } from '@/lib/chat';
import { answersBody, firstProgress, needsOnboarding, readKept, readStatus, type Answers, type Kept, type Offers, type Progress } from '@/lib/onboarding-view';
import { newClientId, PHOTO_TEXT } from '@/lib/thread';
import { keepThreadCopy, openThreadCopy } from '@/lib/thread-cache';
import { failed, succeeded, write } from '@/lib/write';

/** Opening the app never waits longer than this to learn whether someone is new. */
const CHECK_MS = 6_000;

export type Onboarding = { status: 'checking' } | { status: 'done' } | { status: 'needed'; start: Progress; offers: Offers };

const CHECKING: Onboarding = { status: 'checking' };
const DONE: Onboarding = { status: 'done' };

let current: { ownerId: string; onboarding: Onboarding } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function show(ownerId: string, onboarding: Onboarding) {
  current = { ownerId, onboarding };
  listeners.forEach((listener) => listener());
}

const keyFor = (ownerId: string) => `onboarding.${ownerId}`;

export async function keep(ownerId: string, kept: NonNullable<Kept>): Promise<void> {
  await SecureStore.setItemAsync(keyFor(ownerId), JSON.stringify(kept)).catch(() => {});
}

async function read(path: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_MS);
  try {
    return await (await apiFetch(path, { signal: controller.signal })).json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Null when this server can't take balance texts. */
export async function balanceTextsLinked(): Promise<boolean | null> {
  const body = (await read('/api/bank/token')) as { ok?: boolean; linked?: boolean } | null;
  return body?.ok ? body.linked === true : null;
}

/** Null in a build without the native half, where even loading push would close the app. */
const loadPush = async () => (requireOptionalNativeModule('ExpoNotificationPermissionsModule') ? import('@/lib/push') : null);

/** Whether Apple's question can still be asked. */
const notificationsOff = async (ownerId: string): Promise<boolean> => (await (await loadPush())?.pushState(ownerId).catch(() => null)) === 'off';

export async function turnOnNotifications(ownerId: string): Promise<void> {
  await (await loadPush())?.turnOnPush(ownerId).catch(() => null);
}

async function check(ownerId: string): Promise<Onboarding> {
  const kept = readKept(await SecureStore.getItemAsync(keyFor(ownerId)).catch(() => null));
  if (kept === 'finished') return DONE;
  const status = readStatus(await read('/api/onboarding'));
  if (!needsOnboarding(status, kept)) {
    if (status?.onboarded) void keep(ownerId, 'finished');
    return DONE;
  }
  const [notifications, linked] = await Promise.all([notificationsOff(ownerId), balanceTextsLinked()]);
  const start = kept ?? firstProgress(status, Intl.DateTimeFormat().resolvedOptions().locale);
  return { status: 'needed', start, offers: { notifications, balanceTexts: linked === false } };
}

/** Whether this person still has questions to answer. */
export function useOnboarding(ownerId: string | null): Onboarding {
  const shown = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!ownerId) current = null;
    if (!ownerId || current?.ownerId === ownerId) return;
    show(ownerId, CHECKING);
    void check(ownerId).then((onboarding) => {
      if (current?.ownerId === ownerId) show(ownerId, onboarding);
    });
  }, [ownerId]);
  if (!ownerId) return DONE;
  return shown?.ownerId === ownerId ? shown.onboarding : CHECKING;
}

export function finishOnboarding(ownerId: string): void {
  void keep(ownerId, 'finished');
  show(ownerId, DONE);
}

export const saveAnswers = (answers: Answers) => write('/api/onboarding', 'POST', answersBody(answers), 'Alfred couldn’t save that. Try again.');

type Spend = { text: string } | { photo: string };
export type FirstSpend = { status: 'waiting' } | { status: 'sending'; said: string; step: string | null } | { status: 'failed'; said: string; problem: string };

/** One message to Alfred. Trying again sends the same one, which the server answers once. */
export function useFirstSpend(ownerId: string, progress: Progress) {
  const [spend, setSpend] = useState<FirstSpend>({ status: 'waiting' });
  const [turn, setTurn] = useState<(Spend & { clientId: string }) | null>(null);
  const asking = useRef(false);

  async function run(body: Spend & { clientId: string }, onSend?: () => void) {
    if (asking.current) return;
    asking.current = true;
    const allowed = await askForAi();
    asking.current = false;
    if (!allowed) return;
    onSend?.();
    const said = 'text' in body ? body.text : PHOTO_TEXT;
    setTurn(body);
    setSpend({ status: 'sending', said, step: null });
    // Closing the app now must not bring this step back for a spend that did get through.
    await keep(ownerId, 'finished');
    const result = await sendTurn(body, (step) => setSpend({ status: 'sending', said, step }));
    if (!result.ok) {
      void keep(ownerId, progress);
      failed();
      return setSpend({ status: 'failed', said, problem: result.text });
    }
    succeeded();
    // So Chat opens on the reply instead of loading it.
    openThreadCopy(ownerId);
    keepThreadCopy(ownerId, result.messages);
    finishOnboarding(ownerId);
  }

  return { spend, send: (said: Spend, onSend?: () => void) => void run({ ...said, clientId: newClientId() }, onSend), again: () => turn && void run(turn) };
}
