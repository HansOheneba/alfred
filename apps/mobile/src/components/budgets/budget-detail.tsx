import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { QuietEmpty } from '@/components/empty-state';
import { Meter } from '@/components/money/budget-rows';
import { SectionHead } from '@/components/money/parts';
import { CategoryTile } from '@/components/money/payment-row';
import { Spacing } from '@/constants/theme';
import { budgetHero, daysText, monthOnly } from '@/lib/budgets-view';
import { categoryLook } from '@/lib/category-look';
import { dayName } from '@/lib/money';
import { budgetLine, rowAmount, rowTitle, type Budget, type LedgerRow } from '@/lib/overview-view';
import { readBudgetPayments } from '@/lib/transaction-pages';
import { usePalette } from '@/lib/use-palette';

type Payments = { status: 'loading' } | { status: 'ready'; rows: LedgerRow[] } | { status: 'error'; text: string };

export function BudgetDetail({ budget, month, today }: { budget: Budget; month: string; today: string }) {
  const palette = usePalette();
  const line = budgetLine(budget, budget.currency);
  const hero = budgetHero(budget);
  const [payments, setPayments] = useState<Payments>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    void readBudgetPayments(budget.category, month).then((result) => {
      if (live) setPayments(result.ok ? { status: 'ready', rows: result.rows } : { status: 'error', text: result.text });
    });
    return () => {
      live = false;
    };
  }, [budget.category, month]);

  const small = [styles.small, { color: hero.over ? palette.danger : palette.muted }];
  const thisMonth = month === today.slice(0, 7);
  return (
    <>
      <View style={styles.summary}>
        <CategoryTile look={categoryLook(budget.category)} size={64} />
        <View accessible accessibilityLabel={hero.label} style={styles.left}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.number, { color: hero.over ? palette.danger : palette.ink }]}>
            <Text style={small}>{budget.currency} </Text>
            {hero.number}
            <Text style={small}>{hero.cents}</Text>
          </Text>
          <Text style={[styles.caption, { color: palette.muted }]}>{hero.caption}</Text>
        </View>
        <View style={styles.progress}>
          <Meter fill={line.fill} over={line.over} thick />
          <View style={styles.under}>
            <Text style={[styles.note, { color: palette.muted }]}>{line.of}</Text>
            <Text style={[styles.note, { color: palette.muted }]}>{daysText(month, today)}</Text>
          </View>
        </View>
      </View>
      <View>
        <SectionHead title="Payments" note={payments.status === 'ready' ? `${payments.rows.length} ${thisMonth ? 'this month' : `in ${monthOnly(month)}`}` : undefined} />
        {payments.status === 'loading' ? (
          <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading payments" />
        ) : payments.status === 'error' ? (
          <Text style={[styles.empty, { color: palette.danger }]} accessibilityRole="alert">
            {payments.text}
          </Text>
        ) : payments.rows.length ? (
          payments.rows.map((row) => <Spent key={row.id} row={row} day={dayName(row.date, today)} />)
        ) : (
          <QuietEmpty icon="checkmark" text={thisMonth ? 'Nothing spent yet' : 'Nothing spent'} />
        )}
      </View>
    </>
  );
}

function Spent({ row, day }: { row: LedgerRow; day: string }) {
  const palette = usePalette();
  return (
    <View accessible style={styles.payment}>
      <CategoryTile look={categoryLook(row.category, row.type)} />
      <View style={styles.what}>
        <Text numberOfLines={1} style={[styles.name, { color: palette.ink }]}>
          {rowTitle(row)}
        </Text>
        <Text style={[styles.note, { color: palette.muted }]}>{day}</Text>
      </View>
      <Text style={[styles.amount, { color: palette.ink }]}>{rowAmount(row).text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { alignItems: 'center', gap: 18, paddingTop: Spacing.one, paddingBottom: 6 },
  left: { alignItems: 'center', gap: 2 },
  number: { fontSize: 40, lineHeight: 48, fontWeight: '700', fontVariant: ['tabular-nums'] },
  small: { fontSize: 18, fontWeight: '500' },
  caption: { fontSize: 16, lineHeight: 22 },
  progress: { alignSelf: 'stretch', gap: Spacing.two },
  under: { flexDirection: 'row', justifyContent: 'space-between' },
  note: { fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'] },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  what: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22 },
  amount: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  waiting: { paddingVertical: Spacing.four },
  empty: { fontSize: 16, lineHeight: 22, textAlign: 'center', paddingVertical: Spacing.three },
});
