import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StreakGradient } from '@/components/art/colors';
import { Flame } from '@/components/art/flame';
import { GlowRings } from '@/components/art/glow-rings';
import { Medal } from '@/components/art/medal';
import { WeekDays } from '@/components/art/week-days';
import { CloseButton } from '@/components/round-button';
import { Corners } from '@/constants/theme';
import { badgeName, badgeState, daysWords, nextBadgeWords, openDay, streakFigure, todayIndex, type Badge, type Milestones } from '@/lib/milestones-view';
import { usePalette } from '@/lib/use-palette';

type Props = { open: boolean; progress: Milestones; onToday: () => void; onClose: () => void; onDismissed: () => void; children?: ReactNode };

/** `children` are the sheets that open over it: iPhone only shows one from inside the page it covers. */
export function MilestonesPage({ open, progress, onToday, onClose, onDismissed, children }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const figure = streakFigure(progress);
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} onDismiss={onDismissed}>
      <StatusBar style="light" />
      <View style={[styles.page, { backgroundColor: palette.heroTop }]}>
        <ScrollView bounces={false} contentContainerStyle={styles.content}>
          <View style={[styles.hero, { paddingTop: insets.top + 50, backgroundImage: `linear-gradient(158deg, ${palette.heroTop} 8%, ${palette.heroBottom} 71%)` }]}>
            <View style={[styles.glow, { top: insets.top + 136 }]}>
              <GlowRings look="milestones" />
            </View>
            <View>
              <Flame width={135} />
            </View>
            <View accessible accessibilityRole="header" accessibilityLabel={`${figure.number} ${figure.label}`} style={styles.figure}>
              <Text style={[styles.number, { color: palette.heroInk }]}>{figure.number}</Text>
              <Text style={[styles.label, { color: palette.heroInk }]}>{figure.label}</Text>
            </View>
          </View>
          <View style={[styles.sheet, { backgroundColor: palette.bg, paddingBottom: Math.max(insets.bottom, 34) }]}>
            <Section title="This week" note={daysWords(progress)}>
              <WeekDays days={progress.week} now={todayIndex(progress)} open={openDay(progress) !== null} onToday={onToday} />
            </Section>
            <Section title="Badges" note={nextBadgeWords(progress.badges)}>
              <View style={styles.badges}>
                {progress.badges.map((badge) => (
                  <BadgeColumn key={badge.id} badge={badge} />
                ))}
              </View>
            </Section>
          </View>
        </ScrollView>
        <View style={[styles.close, { top: insets.top + 4 }]}>
          <CloseButton onPress={onClose} color={isLiquidGlassAvailable() ? palette.heroInk : palette.ink} />
        </View>
      </View>
      {children}
    </Modal>
  );
}

function Section({ title, note, children }: { title: string; note: string | null; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        {note ? <Text style={[styles.note, { color: palette.muted }]}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function BadgeColumn({ badge }: { badge: Badge }) {
  const palette = usePalette();
  const state = badgeState(badge);
  return (
    <View accessible accessibilityLabel={`${badgeName(badge)}, ${state}`} style={styles.badge}>
      <Medal badge={badge.id} state={badge.earnedOn ? 'earned' : 'locked'} width={108} />
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.badgeName, { color: palette.ink }]}>
        {badgeName(badge)}
      </Text>
      {badge.earnedOn ? (
        <Text style={[styles.badgeState, { color: badge.isNew ? palette.accent : palette.muted }]}>{state}</Text>
      ) : (
        <View style={[styles.track, { backgroundColor: palette.lineStrong }]}>
          <View style={[styles.fill, { width: `${(badge.progress / badge.target) * 100}%` }]} />
        </View>
      )}
    </View>
  );
}

const OVERLAP = 34;

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { flexGrow: 1 },
  hero: { alignItems: 'center', gap: 3, paddingBottom: 24 + OVERLAP, overflow: 'hidden' },
  glow: { position: 'absolute', left: 0, right: 0, height: 0 },
  figure: { alignItems: 'center' },
  number: { fontSize: 76, lineHeight: 80, fontWeight: '800' },
  label: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  sheet: { flexGrow: 1, gap: 26, marginTop: -OVERLAP, paddingTop: 26, paddingHorizontal: 20, borderTopLeftRadius: Corners.sheet, borderTopRightRadius: Corners.sheet, borderCurve: 'continuous' },
  section: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  note: { fontSize: 14, lineHeight: 19 },
  badges: { flexDirection: 'row', gap: 8 },
  badge: { flex: 1, alignItems: 'center', gap: 2 },
  badgeName: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  badgeState: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  track: { width: 72, height: 6, marginTop: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundImage: StreakGradient },
  close: { position: 'absolute', left: 16 },
});
