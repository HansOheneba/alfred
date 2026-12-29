import { StyleSheet, Text, View } from 'react-native';

import { CategoryTile } from '@/components/money/payment-row';
import { categoryLook } from '@/lib/category-look';
import { usePalette } from '@/lib/use-palette';

export function PaymentLine({ category, type, title, subtitle, amount }: { category: string; type: 'income' | 'expense'; title: string; subtitle: string; amount: string }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={`${title}, ${subtitle}, ${amount}`} style={styles.row}>
      <CategoryTile round look={categoryLook(category, type)} />
      <View style={styles.what}>
        <Text numberOfLines={1} style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        <Text numberOfLines={1} style={[styles.subtitle, { color: palette.muted }]}>
          {subtitle}
        </Text>
      </View>
      <Text style={[styles.amount, { color: palette.ink }]}>{amount}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 8 },
  what: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22 },
  subtitle: { fontSize: 14, lineHeight: 19 },
  amount: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
});
