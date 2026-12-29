import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Button } from '@/components/button';
import { FilledStage } from '@/components/automation/stage';
import { RoundButton } from '@/components/round-button';
import { motionReduced } from '@/lib/accessibility';
import { SCREEN, type Screen, type Tap } from '@/lib/automation-view';
import { useDark, usePalette } from '@/lib/use-palette';

/** Taken on iOS 27.3 at the size SCREEN names. Retake them all when Shortcuts changes. */
const PICTURES: Record<Screen, { light: number; dark: number }> = {
  new: { light: require('@/assets/images/shortcuts/new-light.webp'), dark: require('@/assets/images/shortcuts/new-dark.webp') },
  automation: { light: require('@/assets/images/shortcuts/automation-light.webp'), dark: require('@/assets/images/shortcuts/automation-dark.webp') },
  sender: { light: require('@/assets/images/shortcuts/sender-light.webp'), dark: require('@/assets/images/shortcuts/sender-dark.webp') },
  menu: { light: require('@/assets/images/shortcuts/menu-light.webp'), dark: require('@/assets/images/shortcuts/menu-dark.webp') },
  text: { light: require('@/assets/images/shortcuts/text-light.webp'), dark: require('@/assets/images/shortcuts/text-dark.webp') },
  ghs: { light: require('@/assets/images/shortcuts/ghs-light.webp'), dark: require('@/assets/images/shortcuts/ghs-dark.webp') },
  search: { light: require('@/assets/images/shortcuts/search-light.webp'), dark: require('@/assets/images/shortcuts/search-dark.webp') },
  list: { light: require('@/assets/images/shortcuts/list-light.webp'), dark: require('@/assets/images/shortcuts/list-dark.webp') },
  action: { light: require('@/assets/images/shortcuts/action-light.webp'), dark: require('@/assets/images/shortcuts/action-dark.webp') },
  message: { light: require('@/assets/images/shortcuts/message-light.webp'), dark: require('@/assets/images/shortcuts/message-dark.webp') },
  variable: { light: require('@/assets/images/shortcuts/variable-light.webp'), dark: require('@/assets/images/shortcuts/variable-dark.webp') },
  pick: { light: require('@/assets/images/shortcuts/pick-light.webp'), dark: require('@/assets/images/shortcuts/pick-dark.webp') },
  done: { light: require('@/assets/images/shortcuts/done-light.webp'), dark: require('@/assets/images/shortcuts/done-dark.webp') },
};

type Props = {
  taps: readonly Tap[];
  problem: React.ReactNode;
  /** Shortcuts was opened before, so it is only gone back to. */
  started?: boolean;
  /** Opens Shortcuts, at the start the first time. Resolves to false when it couldn't. */
  onOpen: (first: boolean) => Promise<boolean>;
  onMatches: () => void;
  onBack: () => void;
  onClose: () => void;
};

/** The real Shortcuts screens, one tap at a time. Tapping the lit spot goes on, as it does in Shortcuts. */
export function Walkthrough({ taps, problem, started = false, onOpen, onMatches, onBack, onClose }: Props) {
  const palette = usePalette();
  const [at, setAt] = useState(0);
  const [opened, setOpened] = useState(started);
  const tap = taps[at];
  const last = at === taps.length - 1;
  const next = () => setAt((index) => Math.min(index + 1, taps.length - 1));

  async function open() {
    if (!(await onOpen(!opened))) return;
    if (!opened) setAt(0);
    setOpened(true);
  }

  return (
    <FilledStage
      onClose={onClose}
      onBack={onBack}
      footer={
        <>
          {problem}
          <View style={styles.steps}>
            <RoundButton icon="chevron.left" label="Previous picture" disabled={at === 0} onPress={() => setAt(at - 1)} />
            <View accessibilityElementsHidden style={styles.bar}>
              {taps.map(({ screen }, index) => (
                <View key={screen} style={[styles.part, { backgroundColor: index <= at ? palette.accent : palette.lineStrong }]} />
              ))}
            </View>
            <RoundButton icon="chevron.right" label="Next picture" disabled={last} onPress={next} />
          </View>
          {last && opened ? null : <Button title={opened ? 'Back to Shortcuts' : 'Open Shortcuts'} onPress={() => void open()} />}
          {last ? <Button title="Mine looks like this" kind={opened ? 'primary' : 'plain'} onPress={onMatches} /> : null}
        </>
      }>
      <View style={styles.words}>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.title, { color: palette.ink }]}>
          {tap.title}
        </Text>
        <Text style={[styles.note, { color: palette.muted }]}>{tap.note ?? ' '}</Text>
      </View>
      <View style={[styles.room, tap.spot && tap.spot[1] > SCREEN.height / 2 && styles.lower]}>
        <Phone tap={tap} label={`Picture ${at + 1} of ${taps.length}. ${tap.title}`} onPress={last ? undefined : next} />
      </View>
    </FilledStage>
  );
}

function Phone({ tap, label, onPress }: { tap: Tap; label: string; onPress?: () => void }) {
  const palette = usePalette();
  const dark = useDark();
  return (
    <Pressable accessibilityRole={onPress ? 'button' : 'image'} accessibilityLabel={label} disabled={!onPress} onPress={onPress} style={[styles.phone, { borderColor: dark ? palette.lineStrong : palette.ink }]}>
      <Image source={PICTURES[tap.screen][dark ? 'dark' : 'light']} transition={motionReduced() ? 0 : 200} contentFit="cover" accessible={false} accessibilityIgnoresInvertColors style={StyleSheet.absoluteFill} />
      {tap.spot ? <Spot key={tap.screen} spot={tap.spot} /> : null}
    </Pressable>
  );
}

const percent = (part: number, whole: number) => `${(part / whole) * 100}%` as const;

/** Dims all but the place to tap, with a ring that beats around it. */
function Spot({ spot: [x, y, width, height] }: { spot: NonNullable<Tap['spot']> }) {
  const palette = usePalette();
  const beat = useSharedValue(0);
  useEffect(() => {
    if (!motionReduced()) beat.set(withRepeat(withTiming(1, { duration: 1300, easing: Easing.out(Easing.cubic) }), -1));
  }, [beat]);
  const ring = useAnimatedStyle(() => ({ opacity: 1 - beat.get(), transform: [{ scaleX: 1 + beat.get() * 0.14 }, { scaleY: 1 + beat.get() * 0.5 }] }));
  const place = { left: percent(x, SCREEN.width), top: percent(y, SCREEN.height), width: percent(width, SCREEN.width), height: percent(height, SCREEN.height) };
  return (
    <Animated.View pointerEvents="none" entering={motionReduced() ? undefined : FadeIn.delay(160).duration(220)} style={StyleSheet.absoluteFill}>
      <View style={[styles.spot, place, { borderColor: palette.accent }]} />
      <Animated.View style={[styles.ring, place, { borderColor: palette.accent }, ring]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  words: { gap: 2, alignItems: 'center' },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', textAlign: 'center' },
  note: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
  /** The phone is taller than its room, so its words are big enough to read. The end with the place to tap shows. */
  room: { flex: 1, alignItems: 'center', overflow: 'hidden' },
  lower: { justifyContent: 'flex-end' },
  phone: { height: '133%', flexShrink: 0, aspectRatio: SCREEN.width / SCREEN.height, borderWidth: 4, borderRadius: 44, borderCurve: 'continuous', overflow: 'hidden' },
  spot: { position: 'absolute', borderRadius: 12, borderWidth: 2.5, boxShadow: '0 0 0 1200px rgba(0, 0, 0, 0.42)' },
  ring: { position: 'absolute', borderRadius: 12, borderWidth: 2.5 },
  steps: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingBottom: 4 },
  bar: { flex: 1, flexDirection: 'row', gap: 4 },
  part: { flex: 1, height: 4, borderRadius: 2 },
});
