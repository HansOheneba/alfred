import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { categoryLook, type CategoryLook } from '@/lib/category-look';
import { rowAmount, type ActivityRow } from '@/lib/overview-view';
import { usePalette, useTones } from '@/lib/use-palette';

export function CategoryTile({ look, size = 40, round = false }: { look: CategoryLook; size?: number; round?: boolean }) {
  const tone = useTones()[look.tone];
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size * (round ? 0.5 : 0.3), backgroundColor: tone.bg }]}>
      <SymbolView name={look.icon} size={size * 0.48} tintColor={tone.fg} />
    </View>
  );
}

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

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  what: { flex: 1, gap: 2 },
  paymentTitle: { fontSize: 16, fontWeight: '500' },
  paymentSub: { fontSize: 13 },
  amount: { alignItems: 'flex-end', gap: 2 },
  amountText: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  notSpending: { fontSize: 12 },
});
