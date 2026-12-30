import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CategoryTile } from '@/components/money/payment-row';
import { Corners } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { money } from '@/lib/money';
import { budgetLine, type Budget, type Tracked } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

export function Meter({ fill, over, thick = false }: { fill: number; over: boolean; thick?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.meter, thick && styles.meterThick, { backgroundColor: palette.line }]}>
      <View style={[styles.meterFill, { width: `${Math.round(fill * 100)}%`, backgroundColor: over ? palette.danger : palette.accent }]} />
    </View>
  );
}

export function BudgetRow({ budget, currency, onPress }: { budget: Budget; currency: string; onPress?: () => void }) {
  const palette = usePalette();
  const line = budgetLine(budget, currency);
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${budget.category}, ${line.state}, ${line.of}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
      <CategoryTile look={categoryLook(budget.category)} />
      <View style={styles.details}>
        <View style={styles.top}>
          <Text numberOfLines={1} style={[styles.name, { color: palette.ink }]}>
            {budget.category}
          </Text>
          <Text style={[styles.state, line.over ? { color: palette.danger, fontWeight: '600' } : { color: palette.ink }]}>{line.state}</Text>
        </View>
        <Meter fill={line.fill} over={line.over} />
        <Text style={[styles.of, { color: palette.muted }]}>{line.of}</Text>
      </View>
    </Pressable>
  );
}

export function TrackedRow({ item, currency }: { item: Tracked; currency: string }) {
  const palette = usePalette();
  return (
    <View accessible style={[styles.row, styles.tracked]}>
      <CategoryTile look={categoryLook(item.category)} />
      <Text numberOfLines={1} style={[styles.name, { color: palette.ink }]}>
        {item.category}
      </Text>
      <Text style={[styles.state, { color: palette.ink }]}>{money(item.spentMinor, currency)} spent</Text>
    </View>
  );
}

export function BudgetList({ budgets, tracked, currency, onOpen }: { budgets: Budget[]; tracked: Tracked[]; currency: string; onOpen?: (budget: Budget) => void }) {
  return (
    <View>
      {budgets.map((budget) => (
        <BudgetRow key={budget.budgetId} budget={budget} currency={currency} onPress={onOpen ? () => onOpen(budget) : undefined} />
      ))}
      {tracked.map((item) => (
        <TrackedRow key={`tracked-${item.category}`} item={item} currency={currency} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  tracked: { alignItems: 'center' },
  details: { flex: 1, gap: 7 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '500' },
  state: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  of: { fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'] },
  meter: { height: 8, borderRadius: 4, overflow: 'hidden' },
  meterThick: { height: 10, borderRadius: 5 },
  meterFill: { height: '100%', borderRadius: Corners.pill },
});
