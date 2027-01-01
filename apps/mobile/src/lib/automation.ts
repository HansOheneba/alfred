import { Linking, Platform } from 'react-native';

import { API_URL } from '@/lib/config';

import LogWithAlfred, { automationState, NOT_SET_UP, setupRoute, type AutomationState, type AutomationStatus, type LastRun, type SetupRoute } from '../../modules/log-with-alfred';
import { ONE_TAP_IOS } from '../../modules/log-with-alfred/state';

export type { AutomationState, AutomationStatus, LastRun, SetupRoute };
export type AutomationKey = { key: string; account: string; pass?: string; ai: boolean };

/** False on the web, in Expo Go and in builds made before the action existed. */
export const automationSupported = LogWithAlfred !== null;

export const iosVersion = Platform.OS === 'ios' ? parseInt(String(Platform.Version), 10) || 0 : 0;

/** The pictures of Shortcuts are of iOS 27. Older ones look different and get the written cards. */
export const hasPictures = iosVersion >= ONE_TAP_IOS;

/** An iCloud link to a shortcut that carries its own automation. Not yet proven to work for messages. */
const ONE_TAP_LINK = process.env.EXPO_PUBLIC_SHORTCUT_LINK;

export async function saveKey({ key, account, pass, ai }: AutomationKey): Promise<void> {
  await LogWithAlfred?.saveKey(key, account, pass ?? null, API_URL, ai);
}

/** Whether AI may read the payment texts Alfred can't read by itself. A yes sends the ones that waited for it. */
export async function allowAi(allowed: boolean): Promise<void> {
  await LogWithAlfred?.allowAi?.(allowed);
}

/** Tells Alfred this phone has the key, once per key, and turns on its chat mentions. Fails quietly and is not a run. */
export async function linkKey(): Promise<void> {
  await LogWithAlfred?.linkKey();
}

/** Also forgets every text still waiting to be sent. Call it at sign-out. */
export async function clearKey(): Promise<void> {
  await LogWithAlfred?.clearKey();
}

export async function automationStatus(): Promise<AutomationStatus> {
  return LogWithAlfred ? { ...NOT_SET_UP, ...(await LogWithAlfred.status()) } : NOT_SET_UP;
}

export async function readAutomation(): Promise<AutomationState> {
  return automationState(await automationStatus());
}

export async function lastRun(): Promise<LastRun | null> {
  return (await automationStatus()).lastRun;
}

export async function pendingCount(): Promise<number> {
  return (await automationStatus()).pending;
}

/** The app does this by itself whenever it opens. */
export async function sendWaiting(): Promise<void> {
  await LogWithAlfred?.sendWaiting();
}

export function howToSetUp(): SetupRoute {
  return setupRoute({ iosVersion, link: ONE_TAP_LINK });
}

/** Opens the Shortcuts app, or the one-tap link when given one. False when it could not. */
export async function openShortcuts(url = 'shortcuts://'): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
