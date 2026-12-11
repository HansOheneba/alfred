import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, CategoryTile } from '@/components/money/parts';
import { categoryLook } from '@/lib/category-look';
import { money } from '@/lib/money';
import type { MonthCard, MonthCardRow } from '@/lib/thread';
import { usePalette, useTones } from '@/lib/use-palette';

/** "How's my month looking?" as a card: what went out and came in, then each category against its budget. A row asks Alfred about itself. */
export function MonthCardView({ card, onAsk, disabled }: { card: MonthCard; onAsk: (text: string) => void; disabled: boolean }) {
  const palette = usePalette();
  const tones = useTones();
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          {card.title}
        </Text>
        <Text style={[styles.small, { color: palette.muted }]}>{card.span}</Text>
      </View>
      <View style={styles.total}>
        <Text style={[styles.small, { color: palette.muted }]}>Out</Text>
        <Text style={[styles.out, { color: palette.ink }]}>{money(card.outMinor, card.currency)}</Text>
        {card.inMinor > 0 ? (
          <View style={[styles.cameIn, { borderColor: palette.line }]}>
            <View style={[styles.up, { backgroundColor: palette.incomeTint }]}>
              <SymbolView name="chevron.up" size={9} weight="bold" tintColor={palette.income} />
            </View>
            <Text style={[styles.cameInText, { color: palette.ink }]}>{money(card.inMinor, card.currency)} in</Text>
          </View>
        ) : null}
      </View>
      {card.rows.length ? (
        <>
          <View style={styles.split}>
            {card.rows.map((row) => (
              <View key={row.category} style={[styles.part, { flexGrow: Math.max(row.minor, 0), backgroundColor: tones[categoryLook(row.category).tone].fg }]} />
            ))}
          </View>
          <View>
            {card.rows.map((row) => (
              <Row key={row.category} row={row} currency={card.currency} disabled={disabled} onPress={() => onAsk(row.ask)} />
            ))}
          </View>
        </>
      ) : null}
    </Card>
  );
}

function Row({ row, currency, disabled, onPress }: { row: MonthCardRow; currency: string; disabled: boolean; onPress: () => void }) {
  const palette = usePalette();
  const left = row.budget ? row.budget.budgetMinor - row.budget.spentMinor : 0;
  const over = left < 0;
  const against = row.budget ? (over ? `${money(-left, currency)} over` : `of ${money(row.budget.budgetMinor, currency)}`) : '';
  const amount = money(row.minor, currency);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[row.label, amount, against].filter(Boolean).join(', ')}
      accessibilityHint="Asks Alfred about it"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <CategoryTile look={categoryLook(row.category)} size={32} />
      <View style={styles.what}>
        <View style={styles.line}>
          <Text numberOfLines={1} style={[styles.label, { color: palette.ink }]}>
            {row.label}
          </Text>
          <Text style={[styles.amount, { color: over ? palette.danger : palette.ink }]}>{amount}</Text>
        </View>
        {row.budget ? (
          <View style={styles.line}>
            <View style={[styles.track, { backgroundColor: palette.surface2 }]}>
              <View style={[styles.fill, { width: `${Math.min(100, (row.budget.spentMinor / row.budget.budgetMinor) * 100)}%`, backgroundColor: over ? palette.danger : palette.accent }]} />
            </View>
            <Text style={[styles.against, { color: over ? palette.danger : palette.muted }]}>{against}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 16 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 14, fontWeight: '600' },
  small: { fontSize: 13, fontWeight: '500' },
  total: { alignItems: 'flex-start', gap: 4 },
  out: { fontSize: 30, lineHeight: 35, fontWeight: '700', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  cameIn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, paddingLeft: 6, paddingRight: 10, paddingVertical: 5, borderWidth: 1, borderRadius: 999 },
  up: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  cameInText: { fontSize: 13, fontVariant: ['tabular-nums'] },
  split: { flexDirection: 'row', gap: 2, height: 6 },
  part: { flexBasis: 0, minWidth: 3, borderRadius: 3 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  what: { flex: 1, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { flex: 1, fontSize: 15, fontWeight: '600' },
  amount: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  against: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
