import * as Notifications from 'expo-notifications';
import { uuid } from 'expo';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { apiFetch } from '@/lib/api';
import { createPush, tabForPush, type PushPermission, type PushResult, type PushState } from '@/lib/push-phone';

export type { PushResult, PushState } from '@/lib/push-phone';

const TOKEN_WAIT_MS = 10_000;
const SERVER_WAIT_MS = 10_000;

const allowed = ({ ios, granted, canAskAgain }: Notifications.NotificationPermissionsStatus): PushPermission => {
  const status = ios?.status;
  // The linter can't see this export, but it is there.
  // eslint-disable-next-line import/namespace
  const { PROVISIONAL, EPHEMERAL, DENIED } = Notifications.IosAuthorizationStatus;
  if (granted || status === PROVISIONAL || status === EPHEMERAL) return 'granted';
  return status === DENIED || !canAskAgain ? 'denied' : 'undetermined';
};

/** Apple never answers while the phone is offline. */
async function deviceToken(): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('No answer from Apple.')), TOKEN_WAIT_MS);
  });
  try {
    return String((await Promise.race([Notifications.getDevicePushTokenAsync(), late])).data);
  } finally {
    clearTimeout(timer);
  }
}

const push = createPush({
  permission: async () => allowed(await Notifications.getPermissionsAsync()),
  ask: async () => allowed(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } })),
  token: deviceToken,
  unregister: () => Notifications.unregisterForNotificationsAsync(),
  clear: async () => {
    await Promise.all([Notifications.dismissAllNotificationsAsync(), Notifications.setBadgeCountAsync(0)]);
  },
  newId: () => uuid.v4(),
  store: { get: (key) => SecureStore.getItemAsync(key), set: (key, value) => SecureStore.setItemAsync(key, value), remove: (key) => SecureStore.deleteItemAsync(key) },
  request: async (method, ownerId, body) => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), SERVER_WAIT_MS);
    try {
      return (await apiFetch('/api/notifications/phone', { method, headers: { 'x-alfred-owner': ownerId }, body: JSON.stringify(body), signal: stop.signal })).ok;
    } finally {
      clearTimeout(timer);
    }
  },
  // A build run from Xcode uses Apple's test server. The server tries the other one if this guess is wrong.
  environment: __DEV__ ? 'sandbox' : 'production',
});

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export const pushState = (ownerId: string): Promise<PushState> => push.state(ownerId);
/** Shows Apple's question the first time only. If they're blocked, offer openPushSettings. */
export const turnOnPush = (ownerId: string): Promise<PushResult> => push.turnOn(ownerId);
export const turnOffPush = (ownerId: string): Promise<PushResult> => push.turnOff(ownerId);
/** Await this before signing out, while Alfred still knows who they are. */
export const leavePush = (ownerId: string): Promise<void> => push.leave(ownerId);
/** For a session that ended by itself. */
export const forgetPush = (): Promise<void> => push.leave(null);
export const openPushSettings = (): Promise<void> => Linking.openSettings();

/** For a settings row or an onboarding step. state is null until it's known. */
export function usePushState(ownerId: string) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const read = () => void pushState(ownerId).then((next) => live && setState(next), () => undefined);
    read();
    const changes = AppState.addEventListener('change', (next) => next === 'active' && read());
    return () => {
      live = false;
      changes.remove();
    };
  }, [ownerId]);

  const change = useCallback(
    async (on: boolean): Promise<PushResult> => {
      setBusy(true);
      try {
        const result = await (on ? turnOnPush(ownerId) : turnOffPush(ownerId));
        setState(result.state);
        return result;
      } finally {
        setBusy(false);
      }
    },
    [ownerId],
  );

  return { state, busy, change };
}

/** Once, inside the signed-in tabs: keeps this phone registered, opens the tapped notification's tab, and puts the unread count on the icon. */
export function usePush(ownerId: string, unreadCount: number): void {
  useEffect(() => {
    const refresh = (token?: string) => void push.refresh(ownerId, token).catch(() => undefined);
    refresh();
    const changes = AppState.addEventListener('change', (next) => next === 'active' && refresh());
    const tokens = Notifications.addPushTokenListener((token: Notifications.DevicePushToken) => refresh(String(token.data)));
    return () => {
      changes.remove();
      tokens.remove();
    };
  }, [ownerId]);

  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    Notifications.clearLastNotificationResponse();
    router.navigate(tabForPush(response.notification.request.content.data));
  }, [response]);

  useEffect(() => {
    void Notifications.setBadgeCountAsync(unreadCount).catch(() => undefined);
  }, [unreadCount]);
}
