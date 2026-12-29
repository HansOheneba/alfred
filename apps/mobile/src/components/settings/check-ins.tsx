import type { SFSymbol } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/money/parts';
import { Disc } from '@/components/settings/rows';
import { Segments } from '@/components/settings/segments';
import { SymbolView } from '@/components/symbol';
import { checkinTimes, clockText, flagsFor, frequencyOf, SETTINGS_FREQUENCIES, zoneName, type AppSettings, type CheckinFrequency, type SettingsPatch, type SlotKey } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';

const SLOT_ICON: Record<SlotKey, SFSymbol> = { morning: 'sun.horizon', commute: 'sun.max', evening: 'moon' };

export function CheckInsCard({ settings, onSave, onTime }: { settings: AppSettings; onSave: (patch: SettingsPatch) => void; onTime: (slot: SlotKey) => void }) {
  const palette = usePalette();
  const { morning, commute, evening } = settings.checkins;
  const frequency = frequencyOf({ morning: morning.on, commute: commute.on, evening: evening.on });
  const times = checkinTimes(settings.checkins);
  const pick = (value: CheckinFrequency) => {
    const on = flagsFor(value);
    onSave({ morningEnabled: on.morning, commuteEnabled: on.commute, eveningEnabled: on.evening });
  };
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          When Alfred checks in
        </Text>
        <Text style={[styles.zone, { color: palette.muted }]}>{zoneName(settings.timezone)}</Text>
      </View>
      <Segments label="How often" choices={SETTINGS_FREQUENCIES} value={frequency} onPick={pick} />
      {times.length ? (
        <View style={styles.day}>
          {times.length > 1 ? <View style={[styles.line, { left: `${50 / times.length}%`, right: `${50 / times.length}%`, backgroundColor: palette.lineStrong }]} /> : null}
          {times.map(({ slot, label, time }) => (
            <Pressable
              key={slot}
              accessibilityRole="button"
              accessibilityLabel={`${label} check-in, ${clockText(time)}`}
              accessibilityHint="Changes the time"
              onPress={() => onTime(slot)}
              style={({ pressed }) => [styles.slot, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={[styles.back, { backgroundColor: palette.surface }]}>
                <Disc icon={SLOT_ICON[slot]} size={44} accent />
              </View>
              <Text style={[styles.name, { color: palette.muted }]}>{label}</Text>
              <View style={[styles.pill, { backgroundColor: palette.surface2 }]}>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.time, { color: palette.accent }]}>
                  {clockText(time)}
                </Text>
                <SymbolView name="chevron.up.chevron.down" size={10} weight="semibold" tintColor={palette.accent} />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  title: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600' },
  zone: { fontSize: 14, lineHeight: 19 },
  day: { flexDirection: 'row' },
  line: { position: 'absolute', top: 21, height: 2 },
  slot: { flex: 1, alignItems: 'center' },
  back: { borderRadius: 22 },
  name: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34, borderRadius: 17, paddingLeft: 10, paddingRight: 8, marginTop: 5 },
  time: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
});
