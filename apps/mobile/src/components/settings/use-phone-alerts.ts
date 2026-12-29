import type { Phone } from '@/components/settings/alerts-sheet';

/** null until lib/push.ts is in this branch: Alerts then shows only the switches Alfred keeps. */
export const usePhoneAlerts = (_ownerId: string): Phone | null => null;
