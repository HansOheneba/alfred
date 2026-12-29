import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { StreakGradient } from '@/components/art/colors';
import { FLAME } from '@/components/art/flame';
import { daysSaid, joinedDays, stretchOf, type Day } from '@/components/art/layout';
import { usePalette } from '@/lib/use-palette';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** `now` is today's place in the week, and `open` says it still needs a check-in. */
export function WeekDays({ days, now, open, onToday }: { days: readonly Day[]; now: number; open: boolean; onToday?: () => void }) {
  const palette = usePalette();
  return (
    <View>
      <View accessible accessibilityRole="image" accessibilityLabel={daysSaid(days)} style={StyleSheet.absoluteFill} />
      <View accessibilityElementsHidden style={styles.row}>
        {LETTERS.map((letter, index) => (
          <Text key={index} maxFontSizeMultiplier={1.5} style={[styles.letter, index === now ? [styles.today, { color: palette.ink }] : { color: palette.muted }]}>
            {letter}
          </Text>
        ))}
      </View>
      <View style={[styles.row, styles.circles]}>
        <View style={styles.centres}>
          {joinedDays(days).map((run) => (
            <View key={run.from} style={[styles.run, stretchOf(run)]}>
              <View style={styles.pill} />
            </View>
          ))}
        </View>
        {LETTERS.map((_, index) => {
          if (days[index]?.done) return <Mark key={index} d="M4.05 9.45L7.47 12.87L13.95 5.67" color="#ffffff" />;
          if (index !== now || !open) return <Unlit key={index} missed={index < now} />;
          return (
            <Pressable key={index} accessible={!!onToday} accessibilityRole="button" accessibilityLabel="Check in today" disabled={!onToday} onPress={onToday} hitSlop={6} style={({ pressed }) => pressed && styles.pressed}>
              <Mark d="M9 3.6V14.4M3.6 9H14.4" color={palette.accent} style={[styles.next, { borderColor: palette.accent, backgroundColor: palette.surface }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A day with no check-in: a flame that went out, or one still to light. */
function Unlit({ missed }: { missed: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.circle, missed ? { backgroundColor: palette.surface2 } : [styles.ahead, { borderColor: palette.lineStrong }]]}>
      <Svg width={19} height={22} viewBox="8 0 84 118">
        <Path d={FLAME} fill={missed ? palette.muted : 'none'} fillOpacity={0.45} stroke={missed ? 'none' : palette.muted} strokeOpacity={0.6} strokeWidth={8} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

function Mark({ d, color, style }: { d: string; color: string; style?: object }) {
  return (
    <View style={[styles.circle, style]}>
      <Svg width={18} height={18} viewBox="0 0 18 18">
        <Path d={d} stroke={color} strokeWidth={2.16} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </View>
  );
}

const CIRCLE = 38;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  letter: { width: CIRCLE, fontSize: 12, lineHeight: 16, fontWeight: '500', textAlign: 'center' },
  today: { fontWeight: '700' },
  circles: { marginTop: 8 },
  centres: { position: 'absolute', left: CIRCLE / 2, right: CIRCLE / 2, top: 0, bottom: 0 },
  run: { position: 'absolute', top: 0, bottom: 0 },
  pill: { position: 'absolute', top: 0, bottom: 0, left: -CIRCLE / 2, right: -CIRCLE / 2, borderRadius: CIRCLE / 2, backgroundImage: StreakGradient },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  next: { borderWidth: 2 },
  ahead: { borderWidth: 1.5, borderStyle: 'dashed' },
  pressed: { opacity: 0.6 },
});
