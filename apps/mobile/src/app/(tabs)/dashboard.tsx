import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DayBarsChart, MonthsChart } from '@/components/money/charts';
import { Card, CategoryTile, EmptyCard, Meter, MonthSwitcher, PaymentRow, RowLine, SectionHead } from '@/components/money/parts';
import { MoneyScroll } from '@/components/money/screen';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { figure, money, SHORT_MONTHS } from '@/lib/money';
import { useOverview } from '@/lib/overview';
import {
  budgetLine, budgetsReady, compared, dayBars, firstDashboardMonth, lastMonths, monthBudgets, monthTotals, recentDay, recentPayments,
  shiftMonth, watching, whereItWent, type Overview,
} from '@/lib/overview-view';
import { usePalette, useTones } from '@/lib/use-palette';

/** Home's month at a glance: money in and out, where it went, budgets, the latest payments and how months compare. */
export default function DashboardScreen() {
  const { load, refresh } = useOverview();
  return (
    <MoneyScroll title="Dashboard" load={load} refresh={refresh}>
      {(overview) => <Month overview={overview} />}
    </MoneyScroll>
  );
}

function Month({ overview }: { overview: Overview }) {
  const thisMonth = overview.today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  if (!overview.hasPayments) {
    return <EmptyCard icon="chart.bar" title="No payments yet" text="Tell Alfred about a payment in the Alfred tab, and your month shows up here." />;
  }
  const recent = recentPayments(overview);
  return (
    <>
      <MonthSwitcher month={month} first={firstDashboardMonth(overview)} last={thisMonth} onChange={(by) => setMonth(shiftMonth(month, by))} />
      <Hero overview={overview} month={month} />
      <WhereItWent overview={overview} month={month} />
      <Budgets overview={overview} month={month} />
      {recent.length ? (
        <View>
          <SectionHead title="Recent transactions" />
          <Card>
            {recent.map((row, index) => (
              <View key={row.id}>
                {index ? <RowLine /> : null}
                <PaymentRow row={row} subtitle={`${row.category} · ${recentDay(row.date, overview.today)}`} />
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      <Compared overview={overview} month={month} />
      <LastMonths overview={overview} month={month} />
    </>
  );
}

function Figure({ minor, currency }: { minor: number; currency: string }) {
  const palette = usePalette();
  const shown = figure(minor);
  return (
    <Text style={{ color: palette.ink }} numberOfLines={1} adjustsFontSizeToFit>
      <Text style={[styles.figureSmall, { color: palette.muted }]}>{currency} </Text>
      <Text style={styles.figure}>{shown.number}</Text>
      <Text style={[styles.figureSmall, { color: palette.muted }]}>{shown.cents}</Text>
    </Text>
  );
}

function Hero({ overview, month }: { overview: Overview; month: string }) {
  const palette = usePalette();
  const totals = monthTotals(overview, month);
  const bars = dayBars(month, overview.today, overview.dayTotals);
  const short = SHORT_MONTHS[Number(month.slice(5, 7)) - 1];
  const side = (label: string, minor: number, inward: boolean) => (
    <View style={styles.side} accessible accessibilityLabel={`${label} ${money(minor, overview.currency)}`}>
      <View style={styles.sideLabel}>
        <View style={[styles.sideIcon, { backgroundColor: inward ? palette.incomeTint : palette.outgoingTint }]}>
          <SymbolView name={inward ? 'arrow.down.left' : 'arrow.up.right'} size={11} weight="bold" tintColor={inward ? palette.income : palette.outgoing} />
        </View>
        <Text style={[styles.sideText, { color: palette.muted }]}>{label}</Text>
      </View>
      <Figure minor={minor} currency={overview.currency} />
    </View>
  );
  return (
    <Card style={styles.hero}>
      <View style={styles.inOut}>
        {side('Came in', totals.income, true)}
        <View style={[styles.divider, { backgroundColor: palette.line }]} />
        {side('Went out', totals.spent, false)}
      </View>
      <DayBarsChart bars={bars} />
      <View style={styles.axis}>
        <Text style={[styles.axisText, { color: palette.muted }]}>1 {short}</Text>
        <Text style={[styles.axisText, { color: palette.muted }]}>
          {bars.length} {short}
        </Text>
      </View>
    </Card>
  );
}

function WhereItWent({ overview, month }: { overview: Overview; month: string }) {
  const palette = usePalette();
  const tones = useTones();
  const slices = whereItWent(overview, month);
  if (!slices.some((slice) => slice.minor > 0)) return null;
  const color = (slice: (typeof slices)[number]) => tones[slice.rest ? 'other' : categoryLook(slice.label).tone].fg;
  return (
    <View>
      <SectionHead title="Where it went" />
      <Card style={styles.padded}>
        <View style={styles.stack}>
          {slices.map((slice) => (
            <View key={slice.label} style={{ flexGrow: slice.minor, backgroundColor: color(slice) }} />
          ))}
        </View>
        {slices.map((slice) => (
          <View key={slice.label} style={styles.slice}>
            <View style={[styles.dot, { backgroundColor: color(slice) }]} />
            <Text style={[styles.sliceLabel, { color: palette.ink }]}>{slice.label}</Text>
            <Text style={[styles.sliceAmount, { color: palette.ink }]}>{money(slice.minor, overview.currency)}</Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

function Budgets({ overview, month }: { overview: Overview; month: string }) {
  const palette = usePalette();
  const budgets = monthBudgets(overview, month);
  const tracked = watching(overview, month);
  if (!budgets.length && !tracked.length) return null;
  if (budgetsReady(budgets, tracked)) {
    const names = [...budgets.map((budget) => budget.category), ...tracked.map((item) => item.category)];
    return (
      <Card style={[styles.padded, styles.ready]}>
        <View style={[styles.readyTile, { backgroundColor: palette.accentSoft }]}>
          <SymbolView name="chart.pie" size={20} tintColor={palette.accent} />
        </View>
        <View style={styles.readyText}>
          <Text style={[styles.readyTitle, { color: palette.ink }]}>
            {names.length} {names.length === 1 ? 'budget' : 'budgets'} ready
          </Text>
          <Text style={[styles.muted, { color: palette.muted }]}>{names.join(', ')}</Text>
        </View>
      </Card>
    );
  }
  return (
    <View>
      <SectionHead title="Budgets" />
      <Card>
        {budgets.map((budget, index) => {
          const line = budgetLine(budget, overview.currency);
          return (
            <View key={budget.budgetId}>
              {index ? <RowLine inset={Spacing.three} /> : null}
              <View style={styles.budget}>
                <View style={styles.budgetTop}>
                  <Text style={[styles.budgetName, { color: palette.ink }]}>{budget.category}</Text>
                  {line.over ? <Text style={[styles.badge, { color: palette.danger, backgroundColor: palette.dangerSoft }]}>Over budget</Text> : null}
                  <Text style={[styles.budgetState, { color: line.over ? palette.danger : palette.muted }]}>{line.state}</Text>
                </View>
                <Meter fill={line.fill} over={line.over} />
                <Text style={[styles.muted, { color: palette.muted }]}>{line.of}</Text>
              </View>
            </View>
          );
        })}
        {tracked.map((item, index) => (
          <View key={`tracked-${item.category}`}>
            {index || budgets.length ? <RowLine inset={Spacing.three} /> : null}
            <View style={styles.tracked}>
              <CategoryTile look={categoryLook(item.category)} size={34} />
              <View style={styles.readyText}>
                <Text style={[styles.budgetName, { color: palette.ink }]}>{item.category}</Text>
                <Text style={[styles.muted, { color: palette.muted }]}>{money(item.spentMinor, overview.currency)} spent this month</Text>
              </View>
            </View>
          </View>
        ))}
      </Card>
    </View>
  );
}

function Compared({ overview, month }: { overview: Overview; month: string }) {
  const palette = usePalette();
  const tones = useTones();
  const result = compared(overview, month);
  if (result.kind === 'empty') {
    return (
      <View>
        <SectionHead title={`Compared with ${result.before}`} />
        <EmptyCard
          icon="chart.bar"
          title="Nothing to compare yet"
          text="Once you have a full month behind you, this shows how your spending in each category changed from last month: what went up, and what went down."
        />
      </View>
    );
  }
  return (
    <View>
      <SectionHead title={`Compared with ${result.before}`} />
      <Card style={styles.padded}>
        <View style={styles.totals}>
          <View style={styles.total}>
            <Text style={[styles.muted, { color: palette.muted }]}>Spent so far</Text>
            <Text style={[styles.totalAmount, { color: palette.ink }]}>{money(result.spent, overview.currency)}</Text>
          </View>
          <View style={styles.total}>
            <Text style={[styles.muted, { color: palette.muted }]}>{result.before}</Text>
            <Text style={[styles.totalAmount, { color: palette.muted }]}>{money(result.spentBefore, overview.currency)}</Text>
          </View>
        </View>
        {result.rows.map((row) => {
          const tone = tones[row.rest ? 'other' : categoryLook(row.label).tone].fg;
          return (
            <View key={row.label} style={styles.compareRow}>
              <View style={styles.slice}>
                <View style={[styles.dot, { backgroundColor: tone }]} />
                <Text style={[styles.sliceLabel, { color: palette.ink }]}>{row.label}</Text>
                <Text style={[styles.sliceAmount, { color: row.direction === 'up' ? palette.outgoing : row.direction === 'down' ? palette.income : palette.muted }]}>{row.change}</Text>
              </View>
              <View style={[styles.compareBar, { width: `${(row.minor / result.most) * 100}%`, backgroundColor: tone }]} />
              <View style={[styles.compareBar, { width: `${(row.previous / result.most) * 100}%`, backgroundColor: palette.line }]} />
            </View>
          );
        })}
      </Card>
    </View>
  );
}

function LastMonths({ overview, month }: { overview: Overview; month: string }) {
  const palette = usePalette();
  const chart = lastMonths(overview, month);
  if (chart.kind === 'empty') {
    return (
      <View>
        <SectionHead title="Last 6 months" />
        <EmptyCard
          icon="chart.bar"
          title="Your months will line up here"
          text="Each month you log adds a pair of bars: what came in and what went out. After a few months you can see which way things are heading."
        />
      </View>
    );
  }
  return (
    <View>
      <SectionHead title="Last 6 months" />
      <Card style={styles.padded}>
        <View style={styles.legend}>
          <View style={[styles.dot, { backgroundColor: palette.income }]} />
          <Text style={[styles.muted, { color: palette.muted }]}>Came in</Text>
          <View style={[styles.dot, styles.legendGap, { backgroundColor: palette.outgoing }]} />
          <Text style={[styles.muted, { color: palette.muted }]}>Went out</Text>
        </View>
        <MonthsChart chart={chart} currency={overview.currency} />
        <View style={[styles.kept, { borderTopColor: palette.line }]}>
          <Text style={[styles.muted, { color: palette.muted }]}>Average kept each month</Text>
          <Text style={[styles.totalAmount, { color: chart.keptDown ? palette.outgoing : palette.ink }]}>{chart.kept}</Text>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { padding: Spacing.three, gap: Spacing.three },
  inOut: { flexDirection: 'row', gap: Spacing.three },
  side: { flex: 1, gap: 6 },
  sideLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sideIcon: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sideText: { fontSize: 13 },
  divider: { width: StyleSheet.hairlineWidth },
  figure: { fontSize: 26, fontWeight: '600', fontVariant: ['tabular-nums'] },
  figureSmall: { fontSize: 15, fontWeight: '500' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -Spacing.two },
  axisText: { fontSize: 12 },
  padded: { padding: Spacing.three, gap: 12 },
  stack: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  slice: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  sliceLabel: { flex: 1, fontSize: 15 },
  sliceAmount: { fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  ready: { flexDirection: 'row', alignItems: 'center' },
  readyTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  readyText: { flex: 1, gap: 2 },
  readyTitle: { fontSize: 16, fontWeight: '600' },
  muted: { fontSize: 13 },
  budget: { padding: Spacing.three, gap: 8 },
  budgetTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  budgetName: { flex: 1, fontSize: 16, fontWeight: '500' },
  badge: { fontSize: 12, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  budgetState: { fontSize: 14, fontVariant: ['tabular-nums'] },
  tracked: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: Spacing.three },
  totals: { flexDirection: 'row', gap: Spacing.three },
  total: { flex: 1, gap: 2 },
  totalAmount: { fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  compareRow: { gap: 4 },
  compareBar: { height: 6, borderRadius: 3, minWidth: 2 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendGap: { marginLeft: Spacing.two },
  kept: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
});
