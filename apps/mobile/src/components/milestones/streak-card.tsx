import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Flame } from '@/components/art/flame';
import { WeekDays } from '@/components/art/week-days';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import { openDay, streakWords, todayIndex, type Milestones } from '@/lib/milestones-view';
import { usePalette } from '@/lib/use-palette';

export function StreakCard({ progress, onOpen, onToday }: { progress: Milestones; onOpen: () => void; onToday: () => void }) {
  const palette = usePalette();
  const { title, sub } = streakWords(progress);
  return (
    <Card style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${sub}`} accessibilityHint="Opens Milestones" onPress={onOpen} style={({ pressed }) => [styles.top, pressed && styles.pressed]}>
        <Flame width={46} />
        <View style={styles.words}>
          <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
          <Text style={[styles.sub, { color: palette.muted }]}>{sub}</Text>
        </View>
        <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={palette.muted} />
      </Pressable>
      <Pressable accessible={false} onPress={onOpen}>
        <WeekDays days={progress.week} now={todayIndex(progress)} open={openDay(progress) !== null} onToday={onToday} />
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, gap: Spacing.three },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  words: { flex: 1, gap: 1 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  sub: { fontSize: 14, lineHeight: 19 },
  pressed: { opacity: 0.6 },
});
