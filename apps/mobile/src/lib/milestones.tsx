import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { takeNewBadge, type Badge } from '@/lib/milestones-view';

/** A badge this phone hasn't celebrated yet, once nothing else covers the screen. */
export function useNewBadge(badges: Badge[], ready: boolean) {
  const ownerId = useAuth().session?.user.id;
  const [shown, setShown] = useState<{ badge: Badge; open: boolean } | null>(null);
  const looking = ready && !shown;

  useEffect(() => {
    if (!looking || !ownerId) return;
    void takeNewBadge(SecureStore, ownerId, badges).then((badge) => {
      if (badge) setShown({ badge, open: true });
    });
  }, [looking, ownerId, badges]);

  return {
    badge: shown?.badge ?? null,
    open: ready && !!shown?.open,
    close: () => setShown((current) => (current ? { ...current, open: false } : null)),
    dismissed: () => setShown(null),
  };
}
