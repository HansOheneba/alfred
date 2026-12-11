import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { Card } from '@/components/money/parts';
import { ChartColors } from '@/constants/theme';
import { axisLabel, axisTicks, slicePath } from '@/lib/chart-shape';
import { money } from '@/lib/money';
import type { CategoryChart, ChartRow, DrawnChart } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

/** Asks Alfred for the payments behind a figure. Null while he can't be asked. */
type Ask = ((text: string) => void) | null;

const colorAt = (index: number) => ChartColors[index % ChartColors.length];
const payments = (count: number) => `${count} ${count === 1 ? 'payment' : 'payments'}`;

/** The chart beside a reply: one Alfred drew on request, or the small one attached to spending answers. */
export function ReplyChart({ chart, onAsk }: { chart: CategoryChart | DrawnChart; onAsk: Ask }) {
  return chart.kind === 'chart' ? <Drawn chart={chart} onAsk={onAsk} /> : <TopCategories chart={chart} />;
}

function TopCategories({ chart }: { chart: CategoryChart }) {
  const palette = usePalette();
  const items = chart.items.slice(0, 6);
  const total = chart.items.reduce((sum, item) => sum + item.minor, 0);
  const share = (minor: number) => (total > 0 ? Math.round((minor / total) * 100) : 0);
  return (
    <Card style={styles.categories}>
      <Bars rows={items.map((item) => ({ ...item, said: `${item.label}, ${money(item.minor, chart.currency)}, ${share(item.minor)}%` }))} currency={chart.currency} onAsk={null} />
      {chart.items.length > items.length ? (
        <Text style={[styles.foot, { color: palette.faint }]}>
          Top {items.length} of {chart.items.length} categories
        </Text>
      ) : null}
    </Card>
  );
}

const TAPS = { donut: 'slice', table: 'row', line: 'point', bar: 'bar' } as const;

function Drawn({ chart, onAsk }: { chart: DrawnChart; onAsk: Ask }) {
  const palette = usePalette();
  const empty = chart.rows.every((row) => row.count === 0);
  return (
    <Card style={styles.drawn}>
      <View style={styles.head}>
        <View style={styles.headWords}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
            {chart.title}
          </Text>
          <Text style={[styles.sub, { color: palette.muted }]}>{chart.subtitle}</Text>
        </View>
        <Text style={[styles.total, { color: palette.ink }]}>{money(chart.totalMinor, chart.currency)}</Text>
      </View>
      {empty ? <Text style={[styles.empty, { color: palette.muted }]}>Nothing recorded for this yet.</Text> : <Body chart={chart} onAsk={onAsk} />}
      {chart.previousTotalMinor !== undefined && !empty ? (
        <View style={styles.keys}>
          <Key color={palette.accent} label={chart.subtitle} />
          <Key color={palette.lineStrong} label={chart.previousLabel ?? 'Before'} />
        </View>
      ) : null}
      {chart.otherCurrencies?.length ? <Text style={[styles.foot, { color: palette.faint }]}>Payments in {chart.otherCurrencies.join(', ')} aren’t included.</Text> : null}
      {!empty && chart.rows.some((row) => row.ask) ? <Text style={[styles.foot, { color: palette.faint }]}>Tap a {TAPS[chart.style]} to see its payments.</Text> : null}
    </Card>
  );
}

function Body({ chart, onAsk }: { chart: DrawnChart; onAsk: Ask }) {
  if (chart.style === 'table') return <Table chart={chart} onAsk={onAsk} />;
  if (chart.style === 'donut') return <Donut chart={chart} onAsk={onAsk} />;
  if (chart.style === 'line' || (chart.by !== 'category' && chart.by !== 'merchant')) return <OverTime chart={chart} onAsk={onAsk} />;
  const comparing = chart.previousTotalMinor !== undefined;
  return <Bars rows={chart.rows.map((row) => ({ ...row, previous: comparing ? (row.previous ?? 0) : undefined, said: saidOf(row, chart) }))} currency={chart.currency} onAsk={onAsk} />;
}

/** One figure in words, for VoiceOver. */
const saidOf = (row: ChartRow, chart: DrawnChart) =>
  [row.label, money(row.minor, chart.currency), payments(row.count), ...(chart.previousTotalMinor !== undefined ? [`${chart.previousLabel ?? 'Before'} ${money(row.previous ?? 0, chart.currency)}`] : [])].join(', ');

function Key({ color, label }: { color: string; label: string }) {
  const palette = usePalette();
  return (
    <View style={styles.key}>
      <View style={[styles.keyLine, { backgroundColor: color }]} />
      <Text style={[styles.foot, { color: palette.faint }]}>{label}</Text>
    </View>
  );
}

/** A figure that asks Alfred about itself when it can, and is only read out when it can't. */
function Figure({ ask, onAsk, said, style, children }: { ask?: string; onAsk: Ask; said: string; style: object; children?: ReactNode }) {
  if (!ask) return <View accessible accessibilityLabel={said} style={style}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityHint="Asks Alfred for its payments"
      disabled={!onAsk}
      onPress={() => onAsk?.(ask)}
      style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}>
      {children}
    </Pressable>
  );
}

type Bar = { label: string; minor: number; previous?: number; ask?: string; said: string };

/** A bar for each category or shop. The amounts are written out, since a finger can't hover for them. */
function Bars({ rows, currency, onAsk }: { rows: Bar[]; currency: string; onAsk: Ask }) {
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  const most = Math.max(1, ...rows.flatMap((row) => [Math.abs(row.minor), Math.abs(row.previous ?? 0)]));
  const amounts = rows.map((row) => money(row.minor, currency));
  // One width for every amount keeps the bars beside them comparable.
  const amountWidth = Math.max(...amounts.map((amount) => amount.length)) * 7.4 * fontScale;
  const bar = (minor: number, style: object) => <View style={[style, { width: `${(Math.abs(minor) / most) * 100}%` }]} />;
  return (
    <View>
      {rows.map((row, index) => (
        <Figure key={row.label} ask={row.ask} onAsk={onAsk} said={row.said} style={[styles.bar, row.ask ? styles.tall : null]}>
          <Text numberOfLines={2} style={[styles.barLabel, { color: palette.muted }]}>
            {row.label}
          </Text>
          <View style={styles.barSpace}>
            {row.previous === undefined ? null : bar(row.previous, [styles.before, { backgroundColor: palette.lineStrong }])}
            {bar(row.minor, [styles.now, { backgroundColor: row.minor < 0 ? palette.outgoing : colorAt(index) }])}
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.barAmount, { width: amountWidth, color: palette.ink }]}>
            {amounts[index]}
          </Text>
        </Figure>
      ))}
    </View>
  );
}

const RING = { middle: 75, inner: 44, outer: 70 };

function Donut({ chart, onAsk }: { chart: DrawnChart; onAsk: Ask }) {
  const palette = usePalette();
  const sizes = chart.rows.map((row) => Math.max(0, row.minor));
  const whole = sizes.reduce((sum, size) => sum + size, 0) || 1;
  const startOf = (index: number) => sizes.slice(0, index).reduce((sum, size) => sum + size, 0) / whole;
  return (
    <View style={styles.donut}>
      <View accessibilityElementsHidden>
        <Svg width={RING.middle * 2} height={RING.middle * 2}>
          {chart.rows.map((row, index) => (
            <Path
              key={row.label}
              d={slicePath(startOf(index), startOf(index + 1), RING)}
              fill={colorAt(index)}
              stroke={palette.bg}
              strokeWidth={1.5}
              onPress={row.ask && onAsk ? () => onAsk(row.ask!) : undefined}
            />
          ))}
        </Svg>
      </View>
      <View style={styles.legend}>
        {chart.rows.map((row, index) => (
          <Figure key={row.label} ask={row.ask} onAsk={onAsk} said={saidOf(row, chart)} style={[styles.legendRow, row.ask ? styles.tall : null]}>
            <View style={[styles.swatch, { backgroundColor: colorAt(index) }]} />
            <Text numberOfLines={2} style={[styles.legendLabel, { color: palette.ink }]}>
              {row.label}
            </Text>
            <Text style={[styles.legendAmount, { color: palette.muted }]}>{money(row.minor, chart.currency)}</Text>
          </Figure>
        ))}
      </View>
    </View>
  );
}

function Table({ chart, onAsk }: { chart: DrawnChart; onAsk: Ask }) {
  const palette = usePalette();
  const comparing = chart.previousTotalMinor !== undefined;
  const cells = (values: string[], style: object) =>
    values.map((value, index) => (
      <Text key={index} style={[styles.cell, index === 0 ? styles.firstCell : index === 2 ? styles.countCell : styles.amountCell, style]}>
        {value}
      </Text>
    ));
  const when = chart.by === 'category' ? 'Category' : chart.by === 'merchant' ? 'Where' : 'When';
  return (
    <View>
      <View accessibilityElementsHidden style={[styles.tableRow, { borderBottomColor: palette.line }]}>
        {cells([when, 'Amount', 'Count', ...(comparing ? [chart.previousLabel ?? 'Before'] : [])], { color: palette.muted, fontWeight: '500' })}
      </View>
      {chart.rows.map((row, index) => (
        <Figure
          key={row.label}
          ask={row.ask}
          onAsk={onAsk}
          said={saidOf(row, chart)}
          style={[styles.tableRow, row.ask ? styles.tall : null, { borderBottomColor: palette.line }, index === chart.rows.length - 1 && styles.lastRow]}>
          {cells([row.label, money(row.minor, chart.currency), String(row.count), ...(comparing ? [money(row.previous ?? 0, chart.currency)] : [])], { color: palette.ink })}
        </Figure>
      ))}
    </View>
  );
}

const PLOT = { height: 180, left: 44, right: 8, top: 8, bottom: 22 };

/** Days, weeks or months along the bottom: a line, or a bar for each. */
function OverTime({ chart, onAsk }: { chart: DrawnChart; onAsk: Ask }) {
  const palette = usePalette();
  const [width, setWidth] = useState(0);
  const { rows, style } = chart;
  const comparing = chart.previousTotalMinor !== undefined;
  const now = rows.map((row) => row.minor / 100);
  const before = comparing ? rows.map((row) => (row.previous ?? 0) / 100) : [];
  const ticks = axisTicks([...now, ...before]);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const band = Math.max(0, width - PLOT.left - PLOT.right) / rows.length;
  const x = (index: number) => PLOT.left + band * (index + 0.5);
  const y = (value: number) => PLOT.top + ((high - value) / (high - low)) * (PLOT.height - PLOT.top - PLOT.bottom);
  const points = (values: number[]) => values.map((value, index) => `${x(index)},${y(value)}`).join(' ');
  // Labels thin out to fit, counted back from the end so the latest one always shows.
  const every = Math.max(1, Math.ceil(44 / Math.max(band, 1)));
  const barWidth = Math.min(comparing ? 14 : 28, band * (comparing ? 0.4 : 0.7));
  const bar = (value: number, left: number, color: string, key: string) => (
    <Rect key={key} x={left} y={Math.min(y(value), y(0))} width={barWidth} height={Math.abs(y(value) - y(0))} rx={Math.min(4, barWidth / 2)} fill={color} />
  );
  return (
    <View style={{ height: PLOT.height }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width ? (
        <Svg accessible={false} width={width} height={PLOT.height}>
          {ticks.map((tick) => (
            <Line key={tick} x1={PLOT.left} x2={width - PLOT.right} y1={y(tick)} y2={y(tick)} stroke={palette.line} />
          ))}
          {ticks.map((tick) => (
            <SvgText key={tick} x={PLOT.left - 8} y={y(tick) + 4} textAnchor="end" fontSize={11} fill={palette.muted}>
              {axisLabel(tick)}
            </SvgText>
          ))}
          {rows.map((row, index) =>
            (rows.length - 1 - index) % every === 0 ? (
              <SvgText key={row.label} x={x(index)} y={PLOT.height - 6} textAnchor="middle" fontSize={11} fill={palette.muted}>
                {row.label}
              </SvgText>
            ) : null,
          )}
          {style === 'line' ? (
            <>
              {comparing ? <Polyline points={points(before)} fill="none" stroke={palette.muted} strokeWidth={1.5} strokeDasharray="4 4" /> : null}
              <Polyline points={points(now)} fill="none" stroke={palette.accent} strokeWidth={2.25} strokeLinejoin="round" />
              {now.map((value, index) => (
                <Circle key={rows[index].label} cx={x(index)} cy={y(value)} r={2.5} fill={palette.bg} stroke={palette.accent} strokeWidth={1.5} />
              ))}
            </>
          ) : (
            rows.flatMap((row, index) => [
              ...(comparing ? [bar(before[index], x(index) - barWidth - 1, palette.lineStrong, `${row.label} before`)] : []),
              bar(now[index], comparing ? x(index) + 1 : x(index) - barWidth / 2, now[index] < 0 ? palette.outgoing : palette.accent, row.label),
            ])
          )}
        </Svg>
      ) : null}
      {/* The whole column answers to a finger: a short bar or a dot is too small to hit. */}
      <View style={styles.columns}>
        {rows.map((row) => (
          <Figure key={row.label} ask={row.ask} onAsk={onAsk} said={saidOf(row, chart)} style={styles.column} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  categories: { alignSelf: 'stretch', padding: 12, borderRadius: 12 },
  drawn: { alignSelf: 'stretch', gap: 10, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 12, borderRadius: 14 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', columnGap: 12 },
  headWords: { flexShrink: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600' },
  sub: { fontSize: 13 },
  total: { fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  empty: { paddingVertical: 18, fontSize: 14, textAlign: 'center' },
  foot: { flexShrink: 1, fontSize: 12 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyLine: { width: 10, height: 3, borderRadius: 2 },
  tall: { minHeight: 44 },
  bar: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 8 },
  barLabel: { width: 92, fontSize: 12 },
  barSpace: { flex: 1, gap: 2 },
  before: { height: 8, borderTopRightRadius: 4, borderBottomRightRadius: 4 },
  now: { height: 18, borderTopRightRadius: 6, borderBottomRightRadius: 6 },
  barAmount: { fontSize: 12, fontWeight: '500', textAlign: 'right', fontVariant: ['tabular-nums'] },
  donut: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 18, rowGap: 12 },
  // Under the ring when there isn't room for names and amounts beside it.
  legend: { flexGrow: 1, minWidth: 200 },
  legendRow: { minHeight: 26, flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendLabel: { flex: 1, fontSize: 14 },
  legendAmount: { fontSize: 14, fontVariant: ['tabular-nums'] },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  lastRow: { borderBottomWidth: 0 },
  cell: { fontSize: 13, fontVariant: ['tabular-nums'] },
  firstCell: { flex: 1.2 },
  amountCell: { flex: 1.2, textAlign: 'right' },
  countCell: { flex: 0.6, textAlign: 'right' },
  columns: { position: 'absolute', top: 0, bottom: 0, left: PLOT.left, right: PLOT.right, flexDirection: 'row' },
  column: { flex: 1 },
});
