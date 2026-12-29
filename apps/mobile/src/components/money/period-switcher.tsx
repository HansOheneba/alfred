import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Glass } from '@/components/glass';
import { CalendarSheet } from '@/components/money/calendar-sheet';
import { SymbolView } from '@/components/symbol';
import { nextPeriod, periodName, type Period } from '@/lib/calendar-view';
import { shortDate } from '@/lib/money';
import { monthName, type DayTotal } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

type Props = { period: Period; first: string; today: string; onChange: (period: Period) => void; days?: readonly DayTotal[] };

/** The name opens a calendar: of days when the page has `days`, otherwise of months. */
export function PeriodSwitcher({ period, first, today, onChange, days }: Props) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const arrow = (by: -1 | 1) => {
    const next = nextPeriod(period, by, { first, today });
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${by < 0 ? 'Previous' : 'Next'} ${period.day ? 'day' : 'month'}`}
        accessibilityState={{ disabled: !next }}
        disabled={!next}
        onPress={() => next && onChange(next)}
        style={({ pressed }) => [styles.arrow, { opacity: next ? (pressed ? 0.6 : 1) : 0.3 }]}>
        <SymbolView name={by < 0 ? 'chevron.left' : 'chevron.right'} size={13} weight="semibold" tintColor={palette.ink} />
      </Pressable>
    );
  };
  return (
    <>
      <Glass interactive style={styles.switcher}>
        {arrow(-1)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={period.day ? shortDate(period.day) : monthName(period.month)}
          accessibilityHint="Opens the calendar"
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.name, pressed && styles.pressed]}>
          <Text style={[styles.nameText, { color: palette.ink }]}>{periodName(period)}</Text>
        </Pressable>
        {arrow(1)}
      </Glass>
      <CalendarSheet
        open={open}
        period={period}
        first={first}
        today={today}
        days={days}
        onPick={(picked) => {
          setOpen(false);
          onChange(picked);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  switcher: { flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 14 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  name: { minWidth: 76, height: 44, alignItems: 'center', justifyContent: 'center' },
  nameText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.6 },
});
