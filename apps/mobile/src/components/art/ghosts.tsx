import { StyleSheet, View } from 'react-native';

import { CategoryTile } from '@/components/money/payment-row';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { categoryLook, UNKNOWN_LOOK, type CategoryLook } from '@/lib/category-look';
import { usePalette, useTones } from '@/lib/use-palette';

const hidden = { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

function Line({ width, strong = false }: { width: number; strong?: boolean }) {
  const palette = usePalette();
  return <View style={[styles.line, { width, backgroundColor: strong ? palette.lineStrong : palette.line }]} />;
}

function Row({ look, wide, front = false }: { look: CategoryLook; wide: number; front?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.row, { backgroundColor: palette.surface, borderColor: palette.line }, front ? styles.front : styles.behind]}>
      <CategoryTile look={look} />
      <View style={styles.lines}>
        <Line width={wide} strong />
        <Line width={wide * 0.62} />
      </View>
      <Line width={46} strong />
    </View>
  );
}

const PAID = [categoryLook('Transport'), categoryLook('Food'), categoryLook('Utilities')];

export function GhostPayments({ searching = false }: { searching?: boolean }) {
  const palette = usePalette();
  const [above, middle, under] = searching ? [UNKNOWN_LOOK, UNKNOWN_LOOK, UNKNOWN_LOOK] : PAID;
  return (
    <View {...hidden} style={styles.payments}>
      <View style={styles.above}>
        <Row look={above} wide={84} />
      </View>
      <View style={styles.under}>
        <Row look={under} wide={92} />
      </View>
      <Row look={middle} wide={108} front />
      {searching ? (
        <View style={[styles.glass, { backgroundColor: palette.accent, borderColor: palette.bg }]}>
          <SymbolView name="magnifyingglass" size={20} weight="semibold" tintColor={palette.accentInk} />
        </View>
      ) : null}
    </View>
  );
}

const LIMITS = [
  { category: 'Food', used: 0.72 },
  { category: 'Transport', used: 0.46 },
  { category: 'Utilities', used: 0.24 },
];

export function GhostBudgets() {
  const palette = usePalette();
  const tones = useTones();
  return (
    <View {...hidden} style={[styles.budgets, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      {LIMITS.map(({ category, used }) => {
        const look = categoryLook(category);
        return (
          <View key={category} style={styles.budget}>
            <CategoryTile look={look} />
            <View style={styles.limit}>
              <View style={styles.ends}>
                <Line width={72} strong />
                <Line width={36} />
              </View>
              <View style={[styles.track, { backgroundColor: palette.surface2 }]}>
                <View style={[styles.used, { width: `${used * 100}%`, backgroundColor: tones[look.tone].fg }]} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { height: 8, borderRadius: 4 },
  row: { width: 280, height: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderRadius: Corners.card, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth },
  front: { boxShadow: '0 10px 28px -8px rgba(28, 23, 51, 0.28)' },
  behind: { opacity: 0.55 },
  lines: { flex: 1, gap: 8 },
  payments: { width: 280, height: 176, justifyContent: 'center' },
  above: { position: 'absolute', top: 0, transform: [{ scale: 0.86 }] },
  under: { position: 'absolute', bottom: 0, transform: [{ scale: 0.86 }] },
  glass: { position: 'absolute', right: -10, bottom: 34, width: 52, height: 52, borderRadius: 26, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  budgets: { width: 280, gap: 18, padding: 18, borderRadius: Corners.card, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, boxShadow: '0 10px 28px -8px rgba(28, 23, 51, 0.22)' },
  budget: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  limit: { flex: 1, gap: 10 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  used: { height: 8, borderRadius: 4 },
});
