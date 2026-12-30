import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { Button } from '@/components/button';
import { Asked, type StepProps } from '@/components/onboarding/asked';
import { Arrive, Notice, StepPage } from '@/components/onboarding/parts';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { checkInText, clock, FREQUENCIES, slotsOn, timesSaid, type Frequency } from '@/lib/onboarding-view';
import { usePalette } from '@/lib/use-palette';

const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');

export function FrequencyStep({ answers, said, onAnswer, onNext, saving, problem }: StepProps & { saving: boolean; problem: string | null }) {
  const palette = usePalette();
  const choose = (frequency: Frequency) => {
    void Haptics.selectionAsync();
    onAnswer({ frequency });
  };
  return (
    <StepPage
      footer={
        <>
          {problem ? (
            <Text accessibilityRole="alert" style={[styles.problem, { color: palette.danger }]}>
              {problem}
            </Text>
          ) : null}
          <Button title="Continue" busy={saving} onPress={onNext} />
        </>
      }>
      <Asked said={said} spoken="How often should I check in?" question="How often should I check in?">
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {FREQUENCIES.map(({ value, label }) => (
            <Choice key={value} label={label} detail={timesSaid(answers.times, value)} on={value === answers.frequency} disabled={saving} onPress={() => choose(value)} />
          ))}
        </View>
      </Asked>
      <Arrive after={2}>
        <Animated.View layout={LinearTransition.duration(240)} style={[styles.phone, { backgroundImage: `linear-gradient(161deg, ${palette.heroTop} 8.5%, ${palette.heroBottom} 70.8%)` }]}>
          <Text style={[styles.today, { color: palette.heroMuted }]}>{today()}</Text>
          {slotsOn(answers.frequency).map((slot) => (
            <Animated.View key={slot} entering={FadeIn.duration(240)} exiting={FadeOut.duration(120)} layout={LinearTransition.duration(240)}>
              <Notice raised time={clock(answers.times[slot])} text={checkInText(slot, answers.name)} />
            </Animated.View>
          ))}
        </Animated.View>
      </Arrive>
    </StepPage>
  );
}

function Choice({ label, detail, on, disabled, onPress }: { label: string; detail: string; on: boolean; disabled: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${label}, ${detail}`}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, on ? styles.chosen : null, { backgroundColor: palette.surface, borderColor: on ? palette.accent : palette.line, opacity: pressed ? 0.7 : 1 }]}>
      <View style={styles.words}>
        <Text style={[styles.label, on && styles.strong, { color: palette.ink }]}>{label}</Text>
        <Text style={[styles.detail, { color: palette.muted }]}>{detail}</Text>
      </View>
      <View style={[styles.mark, on ? { backgroundColor: palette.accent, borderColor: palette.accent } : { borderColor: palette.lineStrong }]}>
        {on ? <SymbolView name="checkmark" size={11} weight="bold" tintColor={palette.accentInk} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  problem: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
  choices: { gap: 10, marginTop: 6 },
  choice: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, margin: 0.5, borderWidth: 1, borderRadius: Corners.card, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 12 },
  chosen: { margin: 0, borderWidth: 2, paddingHorizontal: 15.5, paddingVertical: 11.5 },
  words: { flex: 1 },
  label: { fontSize: 17, lineHeight: 22 },
  strong: { fontWeight: '600' },
  detail: { fontSize: 14, lineHeight: 19 },
  mark: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  phone: { gap: 8, marginTop: 10, borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden', paddingTop: 18, paddingHorizontal: 14, paddingBottom: 14 },
  today: { fontSize: 14, lineHeight: 19, fontWeight: '500', textAlign: 'center', paddingBottom: 6 },
});
