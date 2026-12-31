import { StyleSheet, Text, View } from 'react-native';

import { Disc } from '@/components/settings/rows';
import { AI_GETS } from '@/lib/ai-view';
import { usePalette } from '@/lib/use-palette';

export function WhatClaudeGets() {
  const palette = usePalette();
  return (
    <View style={styles.list}>
      {AI_GETS.map(({ icon, title, detail }) => (
        <View key={title} accessible accessibilityLabel={`${title}. ${detail}`} style={styles.row}>
          <Disc icon={icon} accent />
          <View style={styles.words}>
            <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
            <Text style={[styles.detail, { color: palette.muted }]}>{detail}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  detail: { fontSize: 15, lineHeight: 20 },
});
