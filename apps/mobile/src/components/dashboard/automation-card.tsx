import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

import { FrostBanner } from '@/components/frost-banner';
import { apiFetch } from '@/lib/api';
import { write } from '@/lib/write';

async function offered(): Promise<boolean> {
  try {
    const response = await apiFetch('/api/bank/automation');
    return response.ok && ((await response.json()) as { banner?: boolean }).banner === true;
  } catch {
    return false;
  }
}

/** The server decides when: never linked, and never answered "Not now" on any device. `covered` going off asks again. */
export function AutomationCard({ covered, onSetUp }: { covered: boolean; onSetUp: () => void }) {
  const [shown, setShown] = useState(false);
  const [refused, setRefused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (covered || Platform.OS === 'android') return;
      let left = false;
      void offered().then((offer) => {
        if (!left) setShown(offer);
      });
      return () => {
        left = true;
      };
    }, [covered]),
  );
  if (!shown || refused) return null;
  const notNow = () => {
    setRefused(true);
    void write('/api/bank/automation/banner', 'DELETE', {}, '');
  };
  return <FrostBanner art="text" title={'Payment texts,\nlogged for you'} action="Set it up" onAction={onSetUp} onPress={onSetUp} onClose={notNow} />;
}
