import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Alfred } from '@/components/art/alfred';
import { GlowRings } from '@/components/art/glow-rings';
import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function Welcome({ onStart, onSignIn }: { onStart: () => void; onSignIn: () => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, Spacing.three), backgroundImage: `linear-gradient(142deg, ${palette.heroTop} 8.5%, ${palette.heroBottom} 70.8%)` }]}>
      <StatusBar style="light" />
      <Animated.View entering={FadeIn.duration(600)} style={styles.art}>
        <GlowRings look="welcome" />
        <Floating>
          <Alfred size={304} />
        </Floating>
      </Animated.View>
      <Animated.View entering={FadeInDown.duration(400).delay(150)}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.heroInk }]}>
          Meet Alfred.
        </Text>
        <Text style={[styles.line, { color: palette.heroMuted }]}>
          Keeps track of <Text style={[styles.strong, { color: palette.heroInk }]}>every payment</Text> you mention.
        </Text>
        <Pressable accessibilityRole="button" onPress={onStart} style={({ pressed }) => [styles.start, { backgroundColor: palette.heroInk, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[styles.startText, { color: palette.heroBottom }]}>Get started</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Already have an account? Sign in" onPress={onSignIn} style={({ pressed }) => [styles.signIn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[styles.signInText, { color: palette.heroMuted }]}>
            Already have an account? <Text style={[styles.strong, { color: palette.heroInk }]}>Sign in</Text>
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

function Floating({ children }: { children: ReactNode }) {
  const still = useReducedMotion();
  const lift = useSharedValue(0);
  useEffect(() => {
    if (!still) lift.set(withRepeat(withTiming(-8, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [lift, still]);
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: lift.get() }] }));
  return <Animated.View style={float}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: Spacing.four, overflow: 'hidden' },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 18 },
  title: { fontSize: 34, lineHeight: 41, fontWeight: '700' },
  line: { maxWidth: 255, marginTop: Spacing.two, fontSize: 17, lineHeight: 24 },
  strong: { fontWeight: '600' },
  start: { minHeight: 50, marginTop: 28, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  startText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  signIn: { minHeight: 44, marginTop: 6, alignItems: 'center', justifyContent: 'center' },
  signInText: { fontSize: 15, lineHeight: 20 },
});
