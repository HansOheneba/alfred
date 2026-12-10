import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { BudgetList, Card, CategoryTile, EmptyCard, Meter, MonthSwitcher, PaymentRow, RowLine, SectionHead } from '@/components/money/parts';
import { MoneyScroll } from '@/components/money/screen';
import { Sheet, useSheet } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { dayName, money, MONTHS } from '@/lib/money';
import { useOverview } from '@/lib/overview';
import { budgetLine, daysLeft, firstBudgetMonth, monthBudgets, shiftMonth, watching, type Budget, type LedgerRow, type Overview } from '@/lib/overview-view';
import { readBudgetPayments } from '@/lib/transaction-pages';
import { usePalette } from '@/lib/use-palette';

const monthOnly = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];

/** Each month's budgets, over-budget first; tap one for how it's going and what counted toward it. */
export default function BudgetsScreen() {
  const { load, refresh } = useOverview();
  return (
    <MoneyScroll title="Budgets" load={load} refresh={refresh}>
      {(overview) => <Month overview={overview} />}
    </MoneyScroll>
  );
}

function Month({ overview }: { overview: Overview }) {
  const thisMonth = overview.today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const sheet = useSheet<Budget>();
  const budgets = monthBudgets(overview, month);
  const tracked = watching(overview, month);
  return (
    <>
      <MonthSwitcher month={month} first={firstBudgetMonth(overview)} last={thisMonth} onChange={(by) => setMonth(shiftMonth(month, by))} />
      {budgets.length || tracked.length ? (
        <View>
          <SectionHead title="Your budgets" />
          <BudgetList budgets={budgets} tracked={tracked} currency={overview.currency} onOpen={sheet.show} />
        </View>
      ) : (
        <EmptyCard icon="chart.pie" title={`No budgets for ${monthOnly(month)}`} text="Tell Alfred in the Alfred tab, like “I want to set a budget for food”." />
      )}
      <Sheet open={sheet.open} title={sheet.item ? `${sheet.item.category} budget` : 'Budget'} onClose={sheet.close} onDismissed={sheet.dismissed}>
        {sheet.item ? <BudgetDetail key={sheet.item.budgetId} budget={sheet.item} month={month} today={overview.today} /> : null}
      </Sheet>
    </>
  );
}

type Payments = { status: 'loading' } | { status: 'ready'; rows: LedgerRow[] } | { status: 'error'; text: string };

/** One budget: spent against the limit, what's left and for how many days, and the payments that counted. */
function BudgetDetail({ budget, month, today }: { budget: Budget; month: string; today: string }) {
  const palette = usePalette();
  const line = budgetLine(budget, budget.currency);
  const days = daysLeft(month, today);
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

  const left = line.over ? `${money(budget.spentMinor - budget.budgetMinor, budget.currency)} over` : `${money(budget.remainingMinor, budget.currency)} left`;
  return (
    <>
      <Card style={styles.summary}>
        <View style={styles.head}>
          <CategoryTile look={categoryLook(budget.category)} size={48} />
          <View style={styles.name}>
            <Text style={[styles.category, { color: palette.ink }]}>{budget.category}</Text>
            <Text style={[styles.note, { color: palette.muted }]}>{monthOnly(month)}</Text>
          </View>
          {line.over ? <Text style={[styles.badge, { color: palette.danger, backgroundColor: palette.dangerSoft }]}>Over budget</Text> : null}
        </View>
        <Text style={{ color: palette.muted }}>
          <Text style={[styles.spent, { color: palette.ink }]}>{money(budget.spentMinor, budget.currency)}</Text> of {money(budget.budgetMinor, budget.currency)}
        </Text>
        <Meter fill={line.fill} over={line.over} thick />
        <View style={styles.foot}>
          <Text style={[styles.note, { color: line.over ? palette.danger : palette.muted }]}>{left}</Text>
          <Text style={[styles.note, { color: palette.muted }]}>{days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} left` : 'Month ended'}</Text>
        </View>
      </Card>
      <View>
        <SectionHead
          title="Payments"
          note={payments.status === 'ready' ? `${payments.rows.length} ${month === today.slice(0, 7) ? 'this month' : `in ${monthOnly(month)}`}` : undefined}
        />
        {payments.status === 'loading' ? (
          <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading payments" />
        ) : payments.status === 'error' ? (
          <Text style={[styles.empty, { color: palette.danger }]} accessibilityRole="alert">
            {payments.text}
          </Text>
        ) : payments.rows.length ? (
          <Card>
            {payments.rows.map((row, index) => (
              <View key={row.id}>
                {index ? <RowLine /> : null}
                <PaymentRow row={row} subtitle={dayName(row.date, today)} />
              </View>
            ))}
          </Card>
        ) : (
          <Text style={[styles.empty, { color: palette.muted }]}>
            Nothing spent on {budget.category} in {monthOnly(month)} yet.
          </Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  summary: { padding: Spacing.three, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, gap: 2 },
  category: { fontSize: 18, fontWeight: '600' },
  note: { fontSize: 14 },
  badge: { fontSize: 12, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  spent: { fontSize: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', justifyContent: 'space-between' },
  waiting: { paddingVertical: Spacing.four },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', paddingVertical: Spacing.three },
});
