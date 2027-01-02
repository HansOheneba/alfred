import { StyleSheet, Text, View } from 'react-native';

import { Card, SectionHead } from '@/components/money/parts';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { money, plain } from '@/lib/money';
import { whereItWent, type Overview, type Slice } from '@/lib/overview-view';
import { usePalette, useTones } from '@/lib/use-palette';

const SAMPLE = [
  { tone: 'groceries', share: 5 },
  { tone: 'transport', share: 3 },
  { tone: 'utilities', share: 2 },
] as const;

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
        <View style={styles.bar}>
          {slices.length
            ? slices.map((slice) => <View key={slice.label} style={{ flexGrow: slice.minor, backgroundColor: color(slice) }} />)
            : SAMPLE.map(({ tone, share }) => <View key={tone} style={{ flexGrow: share, backgroundColor: tones[tone].fg, opacity: 0.35 }} />)}
        </View>
        {slices.length ? null : <Text style={[styles.empty, { color: palette.muted }]}>Shows after your first spend</Text>}
        {slices.map((slice) => (
          <View key={slice.label} accessible accessibilityLabel={`${slice.label}, ${money(slice.minor, overview.currency)}`} style={styles.slice}>
            <View style={[styles.dot, { backgroundColor: color(slice) }]} />
            <Text style={[styles.label, { color: palette.ink }]}>{slice.label}</Text>
            <Text style={[styles.amount, { color: palette.ink }]}>{plain(slice.minor)}</Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, gap: 12 },
  bar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  empty: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
  slice: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  label: { flex: 1, fontSize: 16, lineHeight: 22 },
  amount: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
});
