import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Problem } from '@/components/money/form';
import { BottomSheet } from '@/components/money/sheet';
import { minuteOf, timeChoice, timeOf, type AppSettings, type SlotKey } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';

const DAY = 24 * 60;
const TICKS = Array.from({ length: 49 }, (_, index) => index / 48);
const HOURS = ['12 AM', '6 AM', 'Noon', '6 PM', '12 AM'];
const onTheClock = (minute: number) => new Date(2000, 0, 1, Math.floor(minute / 60), minute % 60);

type Props = { slot: SlotKey; checkins: AppSettings['checkins']; saving: boolean; problem: string | null; onSave: (time: string) => Promise<boolean>; onClose: () => void };

export function TimeSheet({ open, onDismissed, ...rest }: Props & { open: boolean; onDismissed: () => void }) {
  const choice = timeChoice(rest.checkins, rest.slot);
  const saved = minuteOf(rest.checkins[rest.slot].time);
  const [draft, setDraft] = useState<number | null>(null);
  const minute = draft ?? saved;
  const done = async () => {
    if (rest.saving) return;
    if (minute === saved || (await rest.onSave(timeOf(minute)))) rest.onClose();
  };
  return (
    <BottomSheet
      open={open}
      title={choice.title}
      trailing={{ title: 'Done', busy: rest.saving, onPress: () => void done() }}
      onClose={() => (rest.problem ? rest.onClose() : void done())}
      onDismissed={() => {
        setDraft(null);
        onDismissed();
      }}>
      <TimePicker choice={choice} minute={minute} onChange={setDraft} />
      {rest.problem ? <Problem text={rest.problem} /> : null}
    </BottomSheet>
  );
}

function TimePicker({ choice, minute, onChange }: { choice: ReturnType<typeof timeChoice>; minute: number; onChange: (minute: number) => void }) {
  const palette = usePalette();
  const dark = useColorScheme() === 'dark';
  return (
    <View>
      <Text style={[styles.hint, { color: palette.muted }]}>{choice.hint}</Text>
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.ruler}>
        {TICKS.map((at, index) => {
          const big = index % 12 === 0;
          return <View key={at} style={[styles.tick, big && styles.big, { left: `${at * 100}%`, backgroundColor: big ? palette.muted : palette.lineStrong }]} />;
        })}
        {choice.others.map((other) => (
          <View key={other} style={[styles.other, { left: `${(other / DAY) * 100}%`, backgroundColor: palette.muted }]} />
        ))}
        <View style={[styles.mark, { left: `${(minute / DAY) * 100}%`, backgroundColor: palette.accent }]} />
        {HOURS.map((hour, index) => (
          <Text
            key={index}
            allowFontScaling={false}
            style={[styles.hour, { color: palette.muted }, index === 0 ? styles.first : index === 4 ? styles.last : { left: `${index * 25}%`, marginLeft: -30, textAlign: 'center' }]}>
            {hour}
          </Text>
        ))}
      </View>
      <DateTimePicker
        value={onTheClock(minute)}
        minimumDate={onTheClock(choice.range.from)}
        maximumDate={onTheClock(choice.range.to)}
        mode="time"
        display="spinner"
        accentColor={palette.accent}
        themeVariant={dark ? 'dark' : 'light'}
        onValueChange={(_event, date) => onChange(date.getHours() * 60 + date.getMinutes())}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 15, lineHeight: 20 },
  ruler: { height: 46, marginTop: 14, marginBottom: 12, marginHorizontal: 5 },
  tick: { position: 'absolute', top: 0, width: 1.5, height: 8, marginLeft: -0.75, borderRadius: 1 },
  big: { height: 14 },
  other: { position: 'absolute', top: 0, width: 3, height: 18, marginLeft: -1.5, borderRadius: 1.5 },
  mark: { position: 'absolute', top: 0, width: 4, height: 30, marginLeft: -2, borderRadius: 2 },
  hour: { position: 'absolute', top: 30, width: 60, fontSize: 12, lineHeight: 16 },
  first: { left: 0 },
  last: { right: 0, textAlign: 'right' },
});
