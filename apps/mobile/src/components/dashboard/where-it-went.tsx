import { StyleSheet, Text, View } from 'react-native';

import { Card, SectionHead } from '@/components/money/parts';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { money } from '@/lib/money';
import { whereItWent, type Overview, type Slice } from '@/lib/overview-view';
import { usePalette, useTones } from '@/lib/use-palette';

export function WhereItWent({ overview, month, starting }: { overview: Overview; month: string; starting: boolean }) {
  const palette = usePalette();
  const tones = useTones();
  const slices = whereItWent(overview, month).filter((slice) => slice.minor > 0);
  if (!slices.length && !starting) return null;
  const color = (slice: Slice) => tones[slice.rest ? 'other' : categoryLook(slice.label).tone].fg;
  return (
    <View>
      <SectionHead title="Where it went" />
      <Card style={styles.card}>
        <View style={[styles.bar, { backgroundColor: slices.length ? undefined : palette.surface2 }]}>
          {slices.map((slice) => (
            <View key={slice.label} style={{ flexGrow: slice.minor, backgroundColor: color(slice) }} />
          ))}
        </View>
        {slices.length ? null : <Text style={[styles.empty, { color: palette.muted }]}>Where your money goes shows here after your first spend.</Text>}
        {slices.map((slice) => (
          <View key={slice.label} accessible style={styles.slice}>
            <View style={[styles.dot, { backgroundColor: color(slice) }]} />
            <Text style={[styles.label, { color: palette.ink }]}>{slice.label}</Text>
            <Text style={[styles.amount, { color: palette.ink }]}>{money(slice.minor, overview.currency)}</Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, gap: 12 },
  bar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  empty: { fontSize: 15, lineHeight: 20 },
  slice: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  label: { flex: 1, fontSize: 16, lineHeight: 22 },
  amount: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
});
