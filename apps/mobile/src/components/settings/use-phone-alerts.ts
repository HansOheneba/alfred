import type { Phone } from '@/components/settings/alerts-sheet';
import { openPushSettings, usePushState } from '@/lib/push';

export function usePhoneAlerts(ownerId: string): Phone {
  return { ...usePushState(ownerId), openSettings: () => void openPushSettings().catch(() => undefined) };
}
