import { SymbolView, type SFSymbol } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInRight, ZoomIn } from 'react-native-reanimated';

import { Card } from '@/components/money/parts';
import type { MilestoneNote } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

/** Check-ins in a week that reach the goal (lib/milestones/progress.ts). */
const WEEKLY_GOAL = 3;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayOf = (date: string) => DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

const BADGES: Record<NonNullable<Extract<MilestoneNote, { kind: 'goal' }>['badge']>, SFSymbol> = { first_week: 'calendar.badge.checkmark', checkins_7: 'star.fill', streak_4: 'flame.fill' };

/** Where the sparks around the medal sit, as on the web card. */
const SPARKS = [
  { top: 8, left: 12, size: 6, opacity: 0.7 }, { top: 4, right: 20, size: 4, opacity: 0.7 }, { bottom: 18, left: 4, size: 4, opacity: 0.7 },
  { bottom: 10, right: 8, size: 6, opacity: 0.7 }, { top: 40, right: 0, size: 4, opacity: 0.4 }, { top: 30, left: 0, size: 3, opacity: 0.4 },
] as const;

/** A week's check-ins, or a goal reached. The stamp lands once, as the card arrives; Reduce Motion skips it. */
export function MilestoneCard({ note, justArrived }: { note: MilestoneNote; justArrived: boolean }) {
  const palette = usePalette();
  return (
    <Animated.View entering={justArrived ? FadeInDown.duration(400) : undefined}>
      <Card style={[styles.card, { backgroundImage: `linear-gradient(180deg, ${palette.accentSoft} 0%, ${palette.bg} 55%)` }]}>
        {note.kind === 'week' ? <Week note={note} justArrived={justArrived} /> : <Medal badge={note.badge} justArrived={justArrived} />}
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          {note.title}
        </Text>
        <Text style={[styles.sub, { color: palette.muted }]}>{note.sub}</Text>
        {note.title === 'Weekly goal reached' ? (
          <View style={styles.pips}>
            {Array.from({ length: WEEKLY_GOAL }, (_, index) => (
              <View key={index} style={[styles.pip, { backgroundColor: palette.accent }]}>
                <SymbolView name="checkmark" size={9} weight="bold" tintColor={palette.accentInk} />
              </View>
            ))}
          </View>
        ) : null}
      </Card>
    </Animated.View>
  );
}

function Week({ note, justArrived }: { note: Extract<MilestoneNote, { kind: 'week' }>; justArrived: boolean }) {
  const palette = usePalette();
  const count = note.done.length;
  const reached = Math.max(0, Math.min(count, WEEKLY_GOAL) - 1);
  const tint = note.chip?.tone === 'accent' ? palette.accent : palette.muted;
  return (
    <>
      <View style={styles.top}>
        <Text style={[styles.small, { color: palette.muted }]}>This week</Text>
        {note.chip ? (
          <Animated.View entering={justArrived ? FadeInRight.duration(350).delay(1150) : undefined} style={[styles.chip, { backgroundColor: note.chip.tone === 'accent' ? palette.bg : palette.surface2 }]}>
            <SymbolView name="flame.fill" size={12} tintColor={tint} />
            <Text style={[styles.small, { color: tint }]}>{note.chip.text}</Text>
          </Animated.View>
        ) : null}
      </View>
      {/* The title says how many; the stamps only draw it. */}
      <View accessibilityElementsHidden style={styles.days}>
        <View style={[styles.track, { width: GAP * (WEEKLY_GOAL - 1), backgroundColor: palette.line }]} />
        <View style={[styles.track, { width: GAP * reached, backgroundColor: palette.accent }]} />
        {Array.from({ length: WEEKLY_GOAL }, (_, index) => {
          const done = index < count;
          const latest = index === count - 1;
          return (
            <View key={index} style={styles.day}>
              <Animated.View
                entering={justArrived && latest ? ZoomIn.springify().delay(700) : undefined}
                style={[styles.stamp, { backgroundColor: done ? palette.accent : palette.surface2 }, index === count && [styles.next, { backgroundColor: palette.bg, borderColor: palette.accent }]]}>
                {done ? <SymbolView name="checkmark" size={18} weight="bold" tintColor={palette.accentInk} /> : null}
              </Animated.View>
              <Text style={[styles.small, { color: latest ? palette.accent : palette.faint }, latest && styles.latest]}>{done ? dayOf(note.done[index]) : ' '}</Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

function Medal({ badge, justArrived }: { badge: Extract<MilestoneNote, { kind: 'goal' }>['badge']; justArrived: boolean }) {
  const palette = usePalette();
  return (
    <View accessibilityElementsHidden style={styles.medalSpace}>
      <View style={[styles.glow, { backgroundColor: palette.accentSoft }]} />
      {SPARKS.map(({ size, opacity, ...place }, index) => (
        <View key={index} style={[styles.spark, place, { width: size, height: size, opacity, backgroundColor: palette.accent }]} />
      ))}
      <Animated.View entering={justArrived ? ZoomIn.springify().delay(200) : undefined} style={[styles.medal, { backgroundColor: palette.accent, boxShadow: `0 0 0 6px ${palette.accentSoft}, 0 8px 20px -6px ${palette.accent}` }]}>
        <SymbolView name={badge ? BADGES[badge] : 'calendar.badge.checkmark'} size={28} tintColor={palette.accentInk} />
      </Animated.View>
    </View>
  );
}

const STAMP = 44;
/** From the middle of one stamp to the middle of the next. */
const GAP = 92;

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: 4, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 20, borderRadius: 24 },
  top: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  small: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 8, paddingRight: 10, paddingVertical: 4, borderRadius: 999 },
  days: { flexDirection: 'row', gap: GAP - STAMP },
  track: { position: 'absolute', top: STAMP / 2 - 1.5, left: STAMP / 2, height: 3, borderRadius: 2 },
  day: { width: STAMP, alignItems: 'center', gap: 6 },
  stamp: { width: STAMP, height: STAMP, borderRadius: STAMP / 2, alignItems: 'center', justifyContent: 'center' },
  next: { borderWidth: 1.5, borderStyle: 'dashed' },
  latest: { fontWeight: '600' },
  title: { marginTop: 4, fontSize: 20, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2, textAlign: 'center' },
  sub: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  medalSpace: { width: 112, height: 96, marginTop: 8, marginBottom: 4, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', top: 6, bottom: 6, left: 14, right: 14, borderRadius: 999 },
  spark: { position: 'absolute', borderRadius: 999 },
  medal: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  pips: { flexDirection: 'row', gap: 4, marginTop: 8 },
  pip: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
