import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Alfred } from '@/components/art/alfred';
import { Spacing } from '@/constants/theme';
import { apiFetch } from '@/lib/api';
import { usePalette } from '@/lib/use-palette';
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
  const palette = usePalette();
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
  return (
    <View style={[styles.card, { backgroundImage: `linear-gradient(172deg, ${palette.heroTop} 8%, ${palette.heroBottom} 71%)` }]}>
      <View style={styles.words}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.heroInk }]}>
          Log your payments automatically
        </Text>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={onSetUp} style={({ pressed }) => [styles.action, { backgroundColor: palette.heroInk }, pressed && styles.pressed]}>
            <Text style={[styles.actionText, { color: palette.heroBottom }]}>Set it up</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={notNow} style={({ pressed }) => [styles.action, { backgroundColor: `${palette.heroInk}29` }, pressed && styles.pressed]}>
            <Text style={[styles.actionText, { color: palette.heroInk }]}>Not now</Text>
          </Pressable>
        </View>
      </View>
      <Alfred size={92} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: 20, borderCurve: 'continuous', paddingVertical: 18, paddingLeft: 18, paddingRight: 14 },
  words: { flex: 1, gap: 14 },
  title: { maxWidth: 200, fontSize: 20, lineHeight: 26, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  action: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, justifyContent: 'center' },
  actionText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
