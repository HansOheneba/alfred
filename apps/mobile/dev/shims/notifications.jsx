import { useSyncExternalStore } from 'react';

/** Allowed, not asked yet, or blocked. An alert can't change it, so `?phone=blocked` in the address does. */
const asked = () => new URLSearchParams(window.location.search).get('phone');
let status = asked() === 'blocked' ? 1 : asked() === 'off' ? 0 : 2;
const nothing = { remove() {} };
const answer = () => ({ granted: status === 2, canAskAgain: status === 0, ios: { status } });

export const DEFAULT_ACTION_IDENTIFIER = 'default';
export const IosAuthorizationStatus = { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 };
export const getPermissionsAsync = async () => answer();
export const requestPermissionsAsync = async () => {
  if (status === 0) status = 2;
  return answer();
};
export const getDevicePushTokenAsync = async () => ({ type: 'ios', data: 'made-up-token' });
export const unregisterForNotificationsAsync = async () => undefined;
export const dismissAllNotificationsAsync = async () => undefined;
export const setBadgeCountAsync = async () => true;
export const setNotificationHandler = () => undefined;
export const addPushTokenListener = () => nothing;
export const clearLastNotificationResponse = () => undefined;
export const useLastNotificationResponse = () => useSyncExternalStore(() => () => undefined, () => null);
