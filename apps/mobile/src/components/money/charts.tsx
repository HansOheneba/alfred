import { StyleSheet, View } from 'react-native';

import type { monthMarks } from '@/lib/chart-shape';
import { usePalette } from '@/lib/use-palette';

const MARK = 4;
const LOWEST = 6;
const HIGHEST = 70;
const ROOM = { empty: 16, flat: 40, bars: 72 } as const;

/** What went out each day, with one picked out when `only` is given. The figures above say the same to VoiceOver. */
export function DayBars({ chart: { shape, days }, only = null }: { chart: ReturnType<typeof monthMarks>; only?: number | null }) {
  const palette = usePalette();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.days, { height: ROOM[shape] }]}>
      {days.map(({ day, logged, height, tall }) => (
        <View
          key={day}
          style={[
            styles.day,
            { backgroundColor: logged || day === only ? palette.accent : palette.lineStrong },
            height ? [styles.bar, { height: Math.max(LOWEST, height * HIGHEST) }] : null,
            only ? day !== only && styles.pale : shape === 'bars' && logged && !tall && styles.pale,
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  day: { flex: 1, height: MARK, borderRadius: 2 },
  bar: { borderRadius: 3 },
  pale: { opacity: 0.45 },
});
