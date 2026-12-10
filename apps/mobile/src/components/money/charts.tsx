import { Chart, Host, type ChartDataPoint } from '@expo/ui/swift-ui';
import { StyleSheet, Text, View } from 'react-native';

import { money } from '@/lib/money';
import type { DayBar, LastMonths } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

/** As on the web: past days and months at 55% and 45%, today and the month shown at full strength. */
const PAST_DAY = '8c';
const PAST_MONTH = '73';
/** A day with nothing, or still to come, keeps a stub this tall on each side. */
const STUB = 2 / 26;
/**
 * Invisible rules at the top and bottom keep each half of the chart the same height, so money in
 * always rises from the middle and money out always drops from it.
 */
const HALVES: ChartDataPoint[] = [
  { x: 'top', y: 1, color: '#00000000' },
  { x: 'bottom', y: -1, color: '#00000000' },
];

/**
 * The month day by day in Swift Charts: money in above the line, money out below, each bar a share of
 * its side's biggest day. Bars on the same day stack, so the two sides meet at zero.
 */
export function DayBarsChart({ bars }: { bars: DayBar[] }) {
  const palette = usePalette();
  const data: ChartDataPoint[] = bars.flatMap((bar) => {
    const x = String(bar.day);
    if (bar.when === 'future') return [{ x, y: STUB, color: palette.line }, { x, y: -STUB, color: palette.line }];
    const alpha = bar.when === 'today' ? '' : PAST_DAY;
    return [{ x, y: bar.income, color: `${palette.income}${alpha}` }, { x, y: -bar.spent, color: `${palette.outgoing}${alpha}` }];
  });
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Host style={styles.days} pointerEvents="none">
        <Chart type="bar" data={data} referenceLines={HALVES} showGrid={false} animate={false} barStyle={{ cornerRadius: 2 }} />
      </Host>
    </View>
  );
}

/** Six months of money in (up) and out (down) on one scale, the month shown at full strength. */
export function MonthsChart({ chart, currency }: { chart: Extract<LastMonths, { kind: 'months' }>; currency: string }) {
  const palette = usePalette();
  const data: ChartDataPoint[] = chart.months.flatMap((month) => {
    const alpha = month.current ? '' : PAST_MONTH;
    return [
      { x: month.label, y: month.income / chart.most, color: `${palette.income}${alpha}` },
      { x: month.label, y: -month.spent / chart.most, color: `${palette.outgoing}${alpha}` },
    ];
  });
  const label = chart.months.map((month) => `${month.label}: income ${money(month.income, currency)}, spent ${money(month.spent, currency)}`).join('; ');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <Host style={styles.months} pointerEvents="none">
        <Chart type="bar" data={data} referenceLines={HALVES} showGrid={false} animate={false} barStyle={{ cornerRadius: 4, width: 18 }} />
      </Host>
      {/* With the axes hidden the bars fill the width in equal bands, so equal columns sit under them. */}
      <View style={styles.labels}>
        {chart.months.map((month) => (
          <Text key={month.month} style={[styles.label, { color: month.current ? palette.ink : palette.muted, fontWeight: month.current ? '600' : '400' }]}>
            {month.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  days: { height: 64 },
  months: { height: 180 },
  labels: { flexDirection: 'row', marginTop: 6 },
  label: { flex: 1, textAlign: 'center', fontSize: 12 },
});
