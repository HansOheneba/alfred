import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

import { useLoggingTrouble } from '@/components/automation/trouble';
import { FrostBanner } from '@/components/frost-banner';
import { write } from '@/lib/write';

/** The server decides when: never linked, and never answered "Not now" on any device. `covered` going off asks again. */
export function AutomationCard({ covered, onSetUp }: { covered: boolean; onSetUp: () => void }) {
  const { glance } = useLoggingTrouble();
  const [shown, setShown] = useState(false);
  const [refused, setRefused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (covered || Platform.OS === 'android') return;
      let left = false;
      void glance().then(({ server }) => {
        if (!left) setShown(server.ok && server.body.banner);
      });
      return () => {
        left = true;
      };
    }, [covered, glance]),
  );
  if (!shown || refused) return null;
  const notNow = () => {
    setRefused(true);
    void write('/api/bank/automation/banner', 'DELETE', {}, '');
  };
  return <FrostBanner art="text" title={'Payment texts,\nlogged for you'} action="Set it up" onAction={onSetUp} onPress={onSetUp} onClose={notNow} />;
}
