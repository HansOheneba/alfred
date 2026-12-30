import type { SFSymbol } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Problem } from '@/components/money/form';
import { BottomSheet, useSheet } from '@/components/money/sheet';
import { Disc } from '@/components/settings/rows';
import { Segments } from '@/components/settings/segments';
import { TimeSheet } from '@/components/settings/time-sheet';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { checkinFields, checkinTimes, clockText, flagsFor, frequencyOf, pickCheckinTime, SETTINGS_FREQUENCIES, zoneName, type AppSettings, type CheckinFrequency, type SettingsPatch, type SlotKey } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';

const SLOT_ICON: Record<SlotKey, SFSymbol> = { morning: 'sun.horizon', commute: 'sun.max', evening: 'moon' };

type Props = {
  open: boolean;
  settings: AppSettings;
  saving: boolean;
  problem: string | null;
  onSave: (patch: SettingsPatch) => Promise<boolean>;
  onTimeOpen: () => void;
  onClose: () => void;
};

export function CheckInsSheet({ open, settings, saving, problem, onSave, onTimeOpen, onClose }: Props) {
  const palette = usePalette();
  const { morning, commute, evening } = settings.checkins;
  const frequency = frequencyOf({ morning: morning.on, commute: commute.on, evening: evening.on });
  const times = checkinTimes(settings.checkins);
  const timeSheet = useSheet<SlotKey>();
  const slot = timeSheet.item ?? 'morning';
  const pick = (value: CheckinFrequency) => {
    const on = flagsFor(value);
    void onSave({ morningEnabled: on.morning, commuteEnabled: on.commute, eveningEnabled: on.evening });
  };
  return (
    <BottomSheet open={open} title="Check-ins" onClose={onClose}>
      <Segments label="How often" choices={SETTINGS_FREQUENCIES} value={frequency} onPick={pick} />
      {times.length ? (
        <View style={styles.day}>
          {times.length > 1 ? <View style={[styles.line, { left: `${50 / times.length}%`, right: `${50 / times.length}%`, backgroundColor: palette.lineStrong }]} /> : null}
          {times.map(({ slot: item, label, time }) => (
            <Pressable
              key={item}
              accessibilityRole="button"
              accessibilityLabel={`${label} check-in, ${clockText(time)}`}
              accessibilityHint="Changes the time"
              onPress={() => {
                onTimeOpen();
                timeSheet.show(item);
              }}
              style={({ pressed }) => [styles.slot, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={[styles.back, { backgroundColor: palette.sheet }]}>
                <Disc icon={SLOT_ICON[item]} size={44} accent />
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
      {times.length ? <Text style={[styles.zone, { color: palette.muted }]}>{zoneName(settings.timezone)}</Text> : null}
      {problem && !timeSheet.open ? <Problem text={problem} /> : null}
      <TimeSheet
        open={timeSheet.open}
        slot={slot}
        checkins={settings.checkins}
        saving={saving}
        problem={problem}
        onSave={(time) => onSave(pickCheckinTime(checkinFields(settings.checkins), slot, time))}
        onClose={timeSheet.close}
        onDismissed={timeSheet.dismissed}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  zone: { fontSize: 14, lineHeight: 19, textAlign: 'center' },
  day: { flexDirection: 'row', paddingTop: 12, paddingBottom: 4 },
  line: { position: 'absolute', top: 33, height: 2 },
  slot: { flex: 1, alignItems: 'center' },
  back: { borderRadius: Corners.pill },
  name: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34, borderRadius: 17, paddingLeft: 10, paddingRight: 8, marginTop: 5 },
  time: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
});
