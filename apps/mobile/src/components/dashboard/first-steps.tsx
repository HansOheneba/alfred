import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Alfred } from '@/components/art/alfred';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import type { FirstStep } from '@/lib/dashboard-view';
import { usePalette } from '@/lib/use-palette';

const STEPS = { record: { icon: 'text.bubble', to: '/' }, budget: { icon: 'chart.pie', to: '/budgets' } } as const;

export function FirstSteps({ steps }: { steps: FirstStep[] }) {
  const palette = usePalette();
  const done = steps.filter((step) => step.done).length;
  return (
    <View style={styles.steps}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <Text accessibilityRole="header" style={[styles.heading, { color: palette.ink }]}>
            Your first steps
          </Text>
          <Text style={[styles.count, { color: palette.muted }]}>
            {done} of {steps.length}
          </Text>
        </View>
        <View accessibilityElementsHidden style={styles.track}>
          {steps.map((step, index) => (
            <View key={step.key} style={[styles.part, { backgroundColor: index < done ? palette.accent : palette.lineStrong }]} />
          ))}
        </View>
        {steps.map((step, index) => (
          <View key={step.key} style={index ? { borderTopWidth: 1, borderTopColor: palette.line } : null}>
            <Step step={step} />
          </View>
        ))}
      </Card>
      <Pressable accessibilityRole="button" accessibilityLabel="Prefer to talk it through? Ask Alfred" onPress={() => router.navigate('/')} style={({ pressed }) => [styles.ask, pressed && styles.pressed]}>
        <Alfred size={32} />
        <Text style={[styles.askText, { color: palette.muted }]}>Prefer to talk it through?</Text>
        <Text style={[styles.askAction, { color: palette.accent }]}>Ask Alfred</Text>
      </Pressable>
    </View>
  );
}

function Step({ step: { key, title, text, done } }: { step: FirstStep }) {
  const palette = usePalette();
  const { icon, to } = STEPS[key];
  if (done) {
    return (
      <View accessible accessibilityLabel={`${title}, done`} style={[styles.step, styles.finished]}>
        <View style={[styles.tile, { backgroundColor: palette.accent }]}>
          <SymbolView name="checkmark" size={18} weight="semibold" tintColor={palette.accentInk} />
        </View>
        <Text style={[styles.title, { color: palette.muted }]}>{title}</Text>
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${text}`} onPress={() => router.navigate(to)} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
      <View style={[styles.tile, { backgroundColor: palette.accentSoft }]}>
        <SymbolView name={icon} size={19} tintColor={palette.accent} />
      </View>
      <View style={styles.words}>
        <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
        <Text style={[styles.text, { color: palette.muted }]}>{text}</Text>
      </View>
      <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={palette.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  steps: { gap: Spacing.two },
  card: { paddingTop: Spacing.three, paddingHorizontal: Spacing.three, paddingBottom: Spacing.one },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  count: { fontSize: 15, lineHeight: 20 },
  track: { flexDirection: 'row', gap: 4, marginBottom: 6 },
  part: { flex: 1, height: 6, borderRadius: 3 },
  step: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12 },
  finished: { minHeight: 56 },
  tile: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22 },
  text: { fontSize: 14, lineHeight: 19 },
  ask: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Spacing.one },
  askText: { flex: 1, fontSize: 15, lineHeight: 20 },
  askAction: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
