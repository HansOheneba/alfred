import { StyleSheet, Text, View } from 'react-native';

import { CategoryTile } from '@/components/money/payment-row';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { categoryLook } from '@/lib/category-look';
import { paymentWords, type LoggedPayment } from '@/lib/automation-view';
import { usePalette } from '@/lib/use-palette';

type TextCard = { from: string; title: string; category: string; amount: string; type: LoggedPayment['type'] };

/** A payment with the text it came from. */
export function LoggedText({ from, title, category, amount, type }: TextCard) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={`${title}, ${category}, ${amount}. ${from}. Logged`}>
      <Card style={styles.text}>
        <View style={styles.source}>
          <SymbolView name="message" size={16} tintColor={palette.muted} />
          <Text numberOfLines={1} style={[styles.from, { color: palette.muted }]}>
            {from}
          </Text>
          <View style={styles.logged}>
            <SymbolView name="checkmark" size={12} weight="semibold" tintColor={palette.income} />
            <Text style={[styles.loggedText, { color: palette.income }]}>Logged</Text>
          </View>
        </View>
        <View style={styles.row}>
          <CategoryTile look={categoryLook(category, type)} round />
          <View style={styles.what}>
            <Text numberOfLines={1} style={[styles.title, { color: palette.ink }]}>
              {title}
            </Text>
            <Text numberOfLines={1} style={[styles.category, { color: palette.muted }]}>
              {category}
            </Text>
          </View>
          <Text style={[styles.amount, { color: palette.ink }]}>{amount}</Text>
        </View>
      </Card>
    </View>
  );
}

export function LoggedPaymentText({ payment }: { payment: LoggedPayment }) {
  return <LoggedText {...paymentWords(payment)} type={payment.type} />;
}

export function LastPayment({ payment }: { payment: LoggedPayment }) {
  const palette = usePalette();
  const { title, detail, signedAmount } = paymentWords(payment);
  return (
    <View accessible accessibilityLabel={`${title}, ${detail}, ${signedAmount}. Logged`}>
      <Card style={styles.last}>
        <View>
          <CategoryTile look={categoryLook(payment.category, payment.type)} size={44} round />
          <View style={[styles.badge, { backgroundColor: palette.income, borderColor: palette.surface }]}>
            <SymbolView name="checkmark" size={9} weight="bold" tintColor={palette.surface} />
          </View>
        </View>
        <View style={styles.lastWhat}>
          <Text numberOfLines={1} style={[styles.lastTitle, { color: palette.ink }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.detail, { color: palette.muted }]}>
            {detail}
          </Text>
        </View>
        <View style={styles.lastAmount}>
          <Text style={[styles.lastTitle, { color: palette.ink }]}>{signedAmount}</Text>
          <Text style={[styles.lastLogged, { color: palette.income }]}>Logged</Text>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  text: { padding: 15, gap: 12 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  from: { flex: 1, fontSize: 13, lineHeight: 18 },
  detail: { fontSize: 13, lineHeight: 18 },
  logged: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  loggedText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  what: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '500' },
  category: { fontSize: 14, lineHeight: 19 },
  amount: { fontSize: 17, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  last: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 14, paddingRight: 16 },
  badge: { position: 'absolute', left: 28, top: 28, width: 18, height: 18, borderRadius: 9, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  lastWhat: { flex: 1, gap: 1 },
  lastTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  lastAmount: { alignItems: 'flex-end', gap: 1 },
  lastLogged: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
});
