import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Spacing } from '@/constants/theme';
import { categoryLook, type CategoryLook } from '@/lib/category-look';
import { money, usedShare } from '@/lib/money';
import { budgetLine, monthName, rowAmount, type ActivityRow, type Budget, type Tracked } from '@/lib/overview-view';
import { usePalette, useTones } from '@/lib/use-palette';

/** A rounded card on the page. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  return <View style={[styles.card, { backgroundColor: palette.bg, borderColor: palette.line }, style]}>{children}</View>;
}

/** A section's heading, with an optional note on the right. */
export function SectionHead({ title, note }: { title: string; note?: string }) {
  const palette = usePalette();
  return (
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.ink }]}>
        {title}
      </Text>
      {note ? <Text style={[styles.note, { color: palette.muted }]}>{note}</Text> : null}
    </View>
  );
}

/** A category's icon on its soft colour. */
export function CategoryTile({ look, size = 40 }: { look: CategoryLook; size?: number }) {
  const tone = useTones()[look.tone];
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: tone.bg }]}>
      <SymbolView name={look.icon} size={size * 0.48} tintColor={tone.fg} />
    </View>
  );
}

/** One payment in a list: its tile, what it was, and the amount, signed as the web signs it. */
export function PaymentRow({ row, subtitle, onPress }: { row: ActivityRow; subtitle: string; onPress?: () => void }) {
  const palette = usePalette();
  const amount = rowAmount(row);
  const color = { in: palette.income, out: palette.outgoing, moved: palette.transfer, aside: palette.ink }[amount.tone];
  const title = row.description || row.category;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${title}, ${subtitle}, ${amount.text}${amount.tone === 'aside' ? ', not spending' : ''}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.payment, pressed && { backgroundColor: palette.surface2 }]}>
      <CategoryTile look={categoryLook(row.category, row.type)} />
      <View style={styles.what}>
        <Text numberOfLines={1} style={[styles.paymentTitle, { color: palette.ink }]}>
          {title}
        </Text>
        <Text numberOfLines={1} style={[styles.paymentSub, { color: palette.muted }]}>
          {subtitle}
        </Text>
      </View>
      <View style={styles.amount}>
        <Text style={[styles.amountText, { color }]}>{amount.text}</Text>
        {amount.tone === 'aside' ? <Text style={[styles.notSpending, { color: palette.muted }]}>Not spending</Text> : null}
      </View>
    </Pressable>
  );
}

/** A thin line between rows in a card, starting after the tile. */
export function RowLine({ inset = 68 }: { inset?: number }) {
  const palette = usePalette();
  return <View style={[styles.line, { marginLeft: inset, backgroundColor: palette.line }]} />;
}

/** How full a budget is; red once it's over. */
export function Meter({ fill, over, thick = false }: { fill: number; over: boolean; thick?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.meter, thick && styles.meterThick, { backgroundColor: palette.surface2 }]}>
      <View style={[styles.meterFill, { width: `${Math.round(fill * 100)}%`, backgroundColor: over ? palette.danger : palette.accent }]} />
    </View>
  );
}

/** A budget in a list: how much is left or over, and how full it is. Opens its detail when it can. */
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

/** A category they keep an eye on with no limit: what went on it this month. */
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

/** A card of budgets, then the categories being watched, with lines between. */
export function BudgetList({ budgets, tracked, currency, onOpen }: { budgets: Budget[]; tracked: Tracked[]; currency: string; onOpen?: (budget: Budget) => void }) {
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
        </View>
      ))}
    </Card>
  );
}

/** Back and forward a month, between the first month there is and this one. */
export function MonthSwitcher({ month, first, last, onChange }: { month: string; first: string; last: string; onChange: (by: -1 | 1) => void }) {
  const palette = usePalette();
  const arrow = (by: -1 | 1) => {
    const disabled = by < 0 ? month <= first : month >= last;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={by < 0 ? 'Previous month' : 'Next month'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={10}
        onPress={() => onChange(by)}
        style={({ pressed }) => [styles.arrow, { backgroundColor: palette.surface2, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 }]}>
        <SymbolView name={by < 0 ? 'chevron.left' : 'chevron.right'} size={14} weight="semibold" tintColor={palette.ink} />
      </Pressable>
    );
  };
  return (
    <View style={styles.switcher}>
      {arrow(-1)}
      <Text style={[styles.month, { color: palette.ink }]}>{monthName(month)}</Text>
      {arrow(1)}
    </View>
  );
}

/** A card for something that has nothing in it yet: what will show here. */
export function EmptyCard({ icon, title, text, children }: { icon: 'chart.bar' | 'chart.pie' | 'list.bullet.rectangle' | 'magnifyingglass'; title: string; text?: string; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <Card style={styles.empty}>
      <View style={[styles.emptyTile, { backgroundColor: palette.accentSoft }]}>
        <SymbolView name={icon} size={22} tintColor={palette.accent} />
      </View>
      <Text style={[styles.emptyTitle, { color: palette.ink }]}>{title}</Text>
      {text ? <Text style={[styles.emptyText, { color: palette.muted }]}>{text}</Text> : null}
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: Spacing.two },
  sectionTitle: { fontSize: 20, fontWeight: '600' },
  note: { fontSize: 14 },
  tile: { alignItems: 'center', justifyContent: 'center' },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  what: { flex: 1, gap: 2 },
  paymentTitle: { fontSize: 16, fontWeight: '500' },
  paymentSub: { fontSize: 13 },
  amount: { alignItems: 'flex-end', gap: 2 },
  amountText: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  notSpending: { fontSize: 12 },
  line: { height: StyleSheet.hairlineWidth },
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
  switcher: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  month: { fontSize: 17, fontWeight: '600' },
  empty: { alignItems: 'center', padding: Spacing.four, gap: Spacing.two },
  emptyTile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.one },
  emptyTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
