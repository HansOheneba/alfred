import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { BottomSheet } from '@/components/money/sheet';
import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import { dayFigures, dayPeriod, monthGrid, monthPeriod, yearMonths, type Period } from '@/lib/calendar-view';
import { MONTHS, shortDate } from '@/lib/money';
import { monthName, shiftMonth, type DayTotal } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const YEAR = 12;

type Props = { open: boolean; period: Period; first: string; today: string; days?: readonly DayTotal[]; onPick: (period: Period) => void; onClose: () => void };

/** Days with money in or out carry a dot. Without `days` it picks a month. */
export function CalendarSheet({ open, period, first, today, days, onPick, onClose }: Props) {
  const [month, setMonth] = useState(period.month);
  const [shown, setShown] = useState(open);
  if (shown !== open) {
    setShown(open);
    if (open) setMonth(period.month);
  }
  const last = today.slice(0, 7);
  const year = month.slice(0, 4);
  const step = (by: -1 | 1) => {
    if (days) return shiftMonth(month, by);
    const next = shiftMonth(month, by * YEAR);
    return next.slice(0, 4) === last.slice(0, 4) && next > last ? last : next.slice(0, 4) === first.slice(0, 4) && next < first ? first : next;
  };
  const allowed = (by: -1 | 1) => step(by) >= first && step(by) <= last;
  return (
    <BottomSheet
      open={open}
      title={days ? monthName(month) : year}
      onClose={onClose}
      right={
        <View style={styles.arrows}>
          <Arrow by={-1} unit={days ? 'month' : 'year'} disabled={!allowed(-1)} onPress={() => setMonth(step(-1))} />
          <Arrow by={1} unit={days ? 'month' : 'year'} disabled={!allowed(1)} onPress={() => setMonth(step(1))} />
        </View>
      }>
      {days ? (
        <>
          <Days month={month} chosen={period.day} first={first} today={today} totals={days} onPick={(day) => onPick(dayPeriod(day))} />
          <View style={styles.whole}>
            <Button title={`All of ${MONTHS[Number(month.slice(5, 7)) - 1]}`} kind="secondary" onPress={() => onPick(monthPeriod(month))} />
          </View>
        </>
      ) : (
        <Months year={year} chosen={period.month} first={first} last={last} onPick={(picked) => onPick(monthPeriod(picked))} />
      )}
    </BottomSheet>
  );
}

function Arrow({ by, unit, disabled, onPress }: { by: -1 | 1; unit: string; disabled: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${by < 0 ? 'Previous' : 'Next'} ${unit}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, { backgroundColor: palette.surface2, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 }]}>
      <SymbolView name={by < 0 ? 'chevron.left' : 'chevron.right'} size={14} weight="semibold" tintColor={palette.ink} />
    </Pressable>
  );
}

function Days({ month, chosen, first, today, totals, onPick }: { month: string; chosen: string | null; first: string; today: string; totals: readonly DayTotal[]; onPick: (day: string) => void }) {
  const palette = usePalette();
  return (
    <View>
      <View accessibilityElementsHidden style={styles.grid}>
        {WEEK.map((letter, index) => (
          <Text key={index} style={[styles.letter, { color: palette.muted }]}>
            {letter}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {monthGrid(month).map((day, index) => {
          if (!day) return <View key={index} style={styles.cell} />;
          const { spent, income } = dayFigures(totals, day);
          const on = day === chosen;
          const disabled = day > today || month < first;
          const said = [shortDate(day), day === today && 'today', spent > 0 && 'money out', income > 0 && 'money in'].filter(Boolean).join(', ');
          return (
            <View key={index} style={styles.cell}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={said}
                accessibilityState={{ selected: on, disabled }}
                disabled={disabled}
                onPress={() => onPick(day)}
                style={({ pressed }) => [styles.day, on ? { backgroundColor: palette.accent } : day === today && { backgroundColor: palette.accentSoft }, pressed && styles.pressed]}>
                <Text maxFontSizeMultiplier={1.4} style={[styles.number, { color: on ? palette.accentInk : disabled ? palette.muted : day === today ? palette.accent : palette.ink }, (on || day === today) && styles.strong, disabled && styles.later]}>
                  {Number(day.slice(8, 10))}
                </Text>
                <View style={styles.dots}>
                  {spent > 0 ? <View style={[styles.dot, { backgroundColor: on ? palette.accentInk : palette.accent }]} /> : null}
                  {income > 0 ? <View style={[styles.dot, { backgroundColor: on ? palette.accentInk : palette.income }]} /> : null}
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Months({ year, chosen, first, last, onPick }: { year: string; chosen: string; first: string; last: string; onPick: (month: string) => void }) {
  const palette = usePalette();
  return (
    <View style={styles.months}>
      {yearMonths(year).map(({ name, month }) => {
        const on = month === chosen;
        const disabled = month < first || month > last;
        return (
          <View key={month} style={styles.monthCell}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={monthName(month)}
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => onPick(month)}
              style={({ pressed }) => [styles.month, { backgroundColor: on ? palette.accent : palette.surface2 }, disabled && styles.later, pressed && styles.pressed]}>
              <Text style={[styles.monthText, { color: on ? palette.accentInk : palette.ink }]}>{name}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  arrows: { flexDirection: 'row', gap: Spacing.two },
  arrow: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  letter: { width: `${100 / 7}%`, fontSize: 13, lineHeight: 28, fontWeight: '500', textAlign: 'center' },
  cell: { width: `${100 / 7}%`, height: 50, alignItems: 'center', justifyContent: 'center' },
  day: { width: 44, height: 46, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', gap: 3 },
  number: { fontSize: 17, lineHeight: 22 },
  strong: { fontWeight: '700' },
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  later: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
  whole: { paddingTop: Spacing.two },
  months: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  monthCell: { width: '25%', padding: 4 },
  month: { height: 52, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  monthText: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
});
