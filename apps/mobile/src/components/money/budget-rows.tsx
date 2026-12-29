import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, RowLine } from '@/components/money/parts';
import { CategoryTile } from '@/components/money/payment-row';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { money, usedShare } from '@/lib/money';
import { budgetLine, type Budget, type Tracked } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

export function Meter({ fill, over, thick = false }: { fill: number; over: boolean; thick?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.meter, thick && styles.meterThick, { backgroundColor: palette.surface2 }]}>
      <View style={[styles.meterFill, { width: `${Math.round(fill * 100)}%`, backgroundColor: over ? palette.danger : palette.accent }]} />
    </View>
  );
}

export function BudgetRow({ budget, currency, onPress }: { budget: Budget; currency: string; onPress?: () => void }) {
  const palette = usePalette();
  const line = budgetLine(budget, currency);
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${budget.category}${line.over ? ', over budget' : ''}, ${line.state}, ${line.of}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.budget, pressed && { backgroundColor: palette.surface2 }]}>
      <View style={styles.budgetTop}>
        <Text style={[styles.budgetName, { color: palette.ink }]}>{budget.category}</Text>
        {line.over ? <Text style={[styles.badge, { color: palette.danger, backgroundColor: palette.dangerSoft }]}>Over budget</Text> : null}
        <Text style={[styles.budgetState, { color: line.over ? palette.danger : palette.muted }]}>{line.state}</Text>
      </View>
      <Meter fill={line.fill} over={line.over} />
      <View style={styles.budgetTop}>
        <Text style={[styles.budgetOf, { color: palette.muted }]}>{line.of}</Text>
        <Text style={[styles.budgetOf, { color: palette.muted }]}>{usedShare(budget.spentMinor, budget.budgetMinor)}</Text>
      </View>
    </Pressable>
  );
}

export function TrackedRow({ item, currency }: { item: Tracked; currency: string }) {
  const palette = usePalette();
  return (
    <View style={styles.tracked}>
      <CategoryTile look={categoryLook(item.category)} size={34} />
      <View style={styles.what}>
        <Text style={[styles.budgetName, { color: palette.ink }]}>{item.category}</Text>
        <Text style={[styles.budgetOf, { color: palette.muted }]}>{money(item.spentMinor, currency)} spent this month</Text>
      </View>
    </View>
  );
}

export function BudgetList({ budgets, tracked, currency, onOpen, offer }: { budgets: Budget[]; tracked: Tracked[]; currency: string; onOpen?: (budget: Budget) => void; offer?: (item: Tracked) => ReactNode }) {
  return (
    <Card>
      {budgets.map((budget, index) => (
        <View key={budget.budgetId}>
          {index ? <RowLine inset={Spacing.three} /> : null}
          <BudgetRow budget={budget} currency={currency} onPress={onOpen ? () => onOpen(budget) : undefined} />
        </View>
      ))}
      {tracked.map((item, index) => (
        <View key={`tracked-${item.category}`}>
          {index || budgets.length ? <RowLine inset={Spacing.three} /> : null}
          <TrackedRow item={item} currency={currency} />
          {offer?.(item)}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  what: { flex: 1, gap: 2 },
  budget: { padding: Spacing.three, gap: 8 },
  budgetTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  budgetName: { flex: 1, fontSize: 16, fontWeight: '500' },
  badge: { fontSize: 12, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  budgetState: { fontSize: 14, fontVariant: ['tabular-nums'] },
  budgetOf: { flex: 1, fontSize: 13, fontVariant: ['tabular-nums'] },
  tracked: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: Spacing.three },
  meter: { height: 6, borderRadius: 3, overflow: 'hidden' },
  meterThick: { height: 10, borderRadius: 5 },
  meterFill: { height: '100%', borderRadius: 999 },
});
