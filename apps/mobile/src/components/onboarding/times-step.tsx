import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { DayTimes } from '@/components/art/day-times';
import { Button } from '@/components/button';
import { BottomSheet } from '@/components/money/sheet';
import { Asked, type StepProps } from '@/components/onboarding/asked';
import { Arrive, Card, Notice, StepPage } from '@/components/onboarding/parts';
import { SymbolView } from '@/components/symbol';
import { checkInText, clock, rangeOf, setTime, SLOTS, slotName, type Slot } from '@/lib/onboarding-view';
import { minuteOf } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';

export function TimesStep({ answers, said, onAnswer, onNext }: StepProps) {
  const palette = usePalette();
  const [chosen, setChosen] = useState<Slot>('morning');
  const [changing, setChanging] = useState(false);
  const choose = (slot: Slot) => {
    void Haptics.selectionAsync();
    setChosen(slot);
  };
  const change = (slot: Slot) => {
    choose(slot);
    setChanging(true);
  };
  return (
    <StepPage footer={<Button title="Continue" onPress={onNext} />}>
      <Asked said={said} spoken="When should I check in?" question="When should I check in?">
        <Card>
          <View style={styles.day}>
            <DayTimes chosen={SLOTS.indexOf(chosen)} onChoose={(index) => choose(SLOTS[index])} />
            <View style={styles.times}>
              {SLOTS.map((slot) => {
                const on = slot === chosen;
                return (
                  <View key={slot} style={styles.time}>
                    <Text style={[styles.name, on && styles.strong, { color: on ? palette.ink : palette.muted }]}>{slotName(slot)}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${slotName(slot)}, ${clock(answers.times[slot])}`}
                      accessibilityHint="Changes the time"
                      hitSlop={{ top: 4, bottom: 6 }}
                      onPress={() => change(slot)}
                      style={({ pressed }) => [styles.pill, { backgroundColor: palette.surface2, opacity: pressed ? 0.6 : 1 }]}>
                      <Text style={[styles.clock, { color: palette.accent }]}>{clock(answers.times[slot])}</Text>
                      <SymbolView name="chevron.up.chevron.down" size={11} weight="semibold" tintColor={palette.accent} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        </Card>
      </Asked>
      <Arrive after={3}>
        <View style={styles.preview}>
          <Text style={[styles.get, { color: palette.muted }]}>In the {chosen} you get</Text>
          <Notice time={clock(answers.times[chosen])} text={checkInText(chosen, answers.name)} />
        </View>
      </Arrive>
      <TimeSheet open={changing} slot={chosen} time={answers.times[chosen]} onChange={(minute) => onAnswer({ times: setTime(answers.times, chosen, minute) })} onClose={() => setChanging(false)} />
    </StepPage>
  );
}

const onTheClock = (minute: number) => new Date(2000, 0, 1, Math.floor(minute / 60), minute % 60);

function TimeSheet({ open, slot, time, onChange, onClose }: { open: boolean; slot: Slot; time: string; onChange: (minute: number) => void; onClose: () => void }) {
  const palette = usePalette();
  const dark = useColorScheme() === 'dark';
  const { from, to } = rangeOf(slot);
  return (
    <BottomSheet open={open} title={slotName(slot)} onClose={onClose}>
      <DateTimePicker
        value={onTheClock(minuteOf(time))}
        minimumDate={onTheClock(from)}
        maximumDate={onTheClock(to)}
        mode="time"
        display="spinner"
        accentColor={palette.accent}
        themeVariant={dark ? 'dark' : 'light'}
        onValueChange={(_event, date) => onChange(date.getHours() * 60 + date.getMinutes())}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  day: { gap: 14, paddingHorizontal: 15, paddingVertical: 15 },
  times: { flexDirection: 'row' },
  time: { flex: 1, alignItems: 'center', gap: 6 },
  name: { fontSize: 14, lineHeight: 19 },
  strong: { fontWeight: '600' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, borderRadius: 18, paddingHorizontal: 10 },
  clock: { fontSize: 15, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  preview: { gap: 8, marginTop: 6 },
  get: { paddingLeft: 16, fontSize: 14, lineHeight: 19, fontWeight: '500' },
});
