import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';

import { Avatar } from '@/components/chat/bubble';
import { usePalette } from '@/lib/use-palette';

/** Alfred working on a reply, with what he's doing once he says. */
export function Thinking({ step }: { step: string | null }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={step ? `Alfred is ${step.charAt(0).toLowerCase()}${step.slice(1)}` : 'Alfred is thinking'} style={styles.row}>
      <Avatar size={24} />
      <View style={styles.dots}>
        <Dot delay={0} />
        <Dot delay={150} />
        <Dot delay={300} />
      </View>
      {step ? (
        <Animated.Text key={step} entering={FadeIn.duration(200)} style={[styles.step, { color: palette.muted }]}>
          {step}…
        </Animated.Text>
      ) : null}
    </View>
  );
}

function Dot({ delay }: { delay: number }) {
  const palette = usePalette();
  const opacity = useSharedValue(0.35);
  useEffect(() => {
    opacity.set(withDelay(delay, withRepeat(withTiming(1, { duration: 450 }), -1, true)));
  }, [opacity, delay]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View style={[styles.dot, { backgroundColor: palette.accent }, pulse]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  step: { flexShrink: 1, fontSize: 14 },
});
