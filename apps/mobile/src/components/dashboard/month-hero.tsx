import { StyleSheet, Text, View } from 'react-native';

import { DayBars } from '@/components/money/charts';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import { dayFigures } from '@/lib/calendar-view';
import { monthMarks } from '@/lib/chart-shape';
import { figure, money, SHORT_MONTHS } from '@/lib/money';
import { monthTotals, type Overview } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

/** With a `day`, that day's money on its month's chart. */
export function MonthHero({ overview, month, day = null }: { overview: Overview; month: string; day?: string | null }) {
  const palette = usePalette();
  const totals = day ? dayFigures(overview.dayTotals, day) : monthTotals(overview, month);
  const chart = monthMarks(month, overview.dayTotals);
  const short = SHORT_MONTHS[Number(month.slice(5, 7)) - 1];
  return (
    <Card style={styles.card}>
      <View style={styles.sides}>
        <Side label="Came in" minor={totals.income} currency={overview.currency} inward />
        <View style={[styles.divider, { backgroundColor: palette.line }]} />
        <Side label="Went out" minor={totals.spent} currency={overview.currency} />
      </View>
      <View style={styles.chart}>
        <DayBars chart={chart} only={day ? Number(day.slice(8, 10)) : null} />
      </View>
      <View style={styles.axis}>
        <Text style={[styles.axisText, { color: palette.muted }]}>1 {short}</Text>
        <Text style={[styles.axisText, { color: palette.muted }]}>
          {chart.days.length} {short}
        </Text>
      </View>
    </Card>
  );
}

function Side({ label, minor, currency, inward = false }: { label: string; minor: number; currency: string; inward?: boolean }) {
  const palette = usePalette();
  const shown = figure(minor);
  return (
    <View style={styles.side} accessible accessibilityLabel={`${label} ${money(minor, currency)}`}>
      <View style={styles.label}>
        <View style={[styles.arrow, { backgroundColor: inward ? palette.incomeTint : palette.outgoingTint }]}>
          <SymbolView name={inward ? 'arrow.down.left' : 'arrow.up.right'} size={11} weight="bold" tintColor={inward ? palette.income : palette.outgoing} />
        </View>
        <Text style={[styles.labelText, { color: palette.muted }]}>{label}</Text>
      </View>
      <Text style={[styles.small, { color: palette.muted }]} numberOfLines={1} adjustsFontSizeToFit>
        {currency} <Text style={[styles.figure, minor ? { color: palette.ink } : null]}>{shown.number}</Text>
        {shown.cents === '.00' ? '' : shown.cents}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three },
  sides: { flexDirection: 'row', gap: Spacing.three },
  side: { flex: 1, gap: 6 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  arrow: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  labelText: { fontSize: 14, lineHeight: 19 },
  divider: { width: 1 },
  small: { fontSize: 13, lineHeight: 29, fontWeight: '500', fontVariant: ['tabular-nums'] },
  figure: { fontSize: 24, fontWeight: '700' },
  chart: { paddingTop: 18 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 },
  axisText: { fontSize: 12, lineHeight: 16 },
});
