import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Alfred } from '@/components/art/alfred';
import { Problem } from '@/components/money/form';
import { Spacing } from '@/constants/theme';
import { offerAmount, offerText } from '@/lib/budget-edit';
import { useOverviewChanged } from '@/lib/overview';
import { usePalette } from '@/lib/use-palette';
import { failed, succeeded, write } from '@/lib/write';

type State = { status: 'shown' } | { status: 'setting' } | { status: 'failed'; text: string } | { status: 'hidden' };

export function Suggestion({ category, offerMinor, currency, month, onChange }: { category: string; offerMinor: number; currency: string; month: string; onChange: () => void }) {
  const palette = usePalette();
  const changed = useOverviewChanged();
  const [state, setState] = useState<State>({ status: 'shown' });
  if (state.status === 'hidden') return null;

  const set = async () => {
    setState({ status: 'setting' });
    const result = await write('/api/budgets', 'POST', { category, amount: offerAmount(offerMinor), period: month }, 'That budget couldn’t be set. Try again.');
    if (!result.ok) {
      failed();
      return setState({ status: 'failed', text: result.text });
    }
    succeeded();
    await changed();
    setState({ status: 'shown' });
  };
  const notNow = async () => {
    setState({ status: 'hidden' });
    const result = await write('/api/budgets/tracked', 'PATCH', { category }, 'That couldn’t be saved.');
    if (result.ok) return void changed();
    failed();
    setState({ status: 'failed', text: result.text });
  };

  const setting = state.status === 'setting';
  return (
    <View style={[styles.card, { backgroundColor: palette.accentSoft }]}>
      <View style={styles.noticed}>
        <Alfred size={40} />
        <Text style={[styles.text, { color: palette.ink }]}>{offerText(category, offerMinor, currency)}</Text>
      </View>
      <View style={styles.choices}>
        <Choice title="Set it" color={palette.accentInk} background={palette.accent} busy={setting} onPress={() => void set()} />
        <Choice title="Change" color={palette.accent} disabled={setting} onPress={onChange} />
        <View style={styles.space} />
        <Choice title="Not now" color={palette.muted} last disabled={setting} onPress={() => void notNow()} />
      </View>
      {state.status === 'failed' ? <Problem text={state.text} /> : null}
    </View>
  );
}

function Choice({ title, onPress, color, background, last = false, busy = false, disabled = false }: { title: string; onPress: () => void; color: string; background?: string; last?: boolean; busy?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, last && styles.last, { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}>
      {busy ? <ActivityIndicator color={color} /> : <Text style={[styles.choiceText, { color }]}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderCurve: 'continuous', padding: Spacing.three, gap: 14 },
  noticed: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, fontSize: 16, lineHeight: 22 },
  choices: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  choice: { minWidth: 70, minHeight: 40, borderRadius: 12, paddingHorizontal: Spacing.three, alignItems: 'center', justifyContent: 'center' },
  last: { paddingRight: 0 },
  choiceText: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  space: { flex: 1 },
});
