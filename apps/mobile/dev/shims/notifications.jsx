/** A phone that hasn't been asked yet. Saying yes works for as long as the page is open. */
export const IosAuthorizationStatus = { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 };
export const DEFAULT_ACTION_IDENTIFIER = 'default';

let status = { granted: false, canAskAgain: true, ios: { status: IosAuthorizationStatus.NOT_DETERMINED } };
const nothing = async () => undefined;

export const getPermissionsAsync = async () => status;
export const requestPermissionsAsync = async () => (status = { granted: true, canAskAgain: true, ios: { status: IosAuthorizationStatus.AUTHORIZED } });
export const getDevicePushTokenAsync = async () => ({ type: 'ios', data: 'a'.repeat(64) });
export const unregisterForNotificationsAsync = nothing;
export const dismissAllNotificationsAsync = nothing;
export const setBadgeCountAsync = async () => true;
export const setNotificationHandler = () => undefined;
export const addPushTokenListener = () => ({ remove: () => undefined });
export const useLastNotificationResponse = () => null;
export const clearLastNotificationResponse = () => undefined;
