import { StyleSheet, Text, View } from 'react-native';

import { CategoryTile } from '@/components/money/payment-row';
import { categoryLook } from '@/lib/category-look';
import { paymentAmount } from '@/lib/dashboard-view';
import { usePalette } from '@/lib/use-palette';

type Payment = { category: string; type: 'income' | 'expense'; minor: number; currency: string };

export function PaymentLine({ payment, title, subtitle }: { payment: Payment; title: string; subtitle: string }) {
  const palette = usePalette();
  const amount = paymentAmount(payment);
  return (
    <View accessible accessibilityLabel={`${title}, ${subtitle}, ${amount}`} style={styles.row}>
      <CategoryTile look={categoryLook(payment.category, payment.type)} />
      <View style={styles.what}>
        <Text numberOfLines={1} style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        <Text numberOfLines={1} style={[styles.subtitle, { color: palette.muted }]}>
          {subtitle}
        </Text>
      </View>
      <Text style={[styles.amount, { color: payment.type === 'income' ? palette.income : palette.outgoing }]}>{amount}</Text>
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
