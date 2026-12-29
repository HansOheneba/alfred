import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { centred } from '@/components/art/layout';

const SIZE = 440;
/** Where each piece rests, from the middle of the medal. */
const PIECES = [
  { x: -127, y: -135, turn: -20, color: '#ffc145' },
  { x: 123, y: -146, turn: 30, color: '#ff7a3d' },
  { x: -91, y: 143, turn: -40, color: '#4fe0f5' },
  { x: 141, y: 128, turn: -15, color: '#ffc145' },
  { x: -147, y: 8, turn: 15, color: '#e5397f' },
  { x: 158, y: -7, turn: -35, color: '#c9a7ff' },
  { x: -44, y: -182, turn: 20, color: '#c9a7ff' },
  { x: 63, y: -201, turn: -50, color: '#4fe0f5' },
  { x: 66, y: 198, turn: 40, color: '#e5397f' },
  { x: -48, y: 215, turn: -25, color: '#ff9a3d' },
];

export function Confetti({ size = SIZE }: { size?: number }) {
  const still = useReducedMotion();
  return (
    <View pointerEvents="none" accessibilityElementsHidden style={[centred(SIZE), { transform: [{ scale: size / SIZE }] }]}>
      {PIECES.map((piece, index) => (
        <Piece key={index} {...piece} delay={(index * 7 % PIECES.length) * 45} still={still} />
      ))}
    </View>
  );
}

function Piece({ x, y, turn, color, delay, still }: (typeof PIECES)[number] & { delay: number; still: boolean }) {
  const landed = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) landed.set(withDelay(delay, withTiming(1, { duration: 900, easing: Easing.out(Easing.back(1.4)) })));
  }, [landed, delay, still]);
  const fall = useAnimatedStyle(() => {
    const left = 1 - landed.get();
    return { opacity: Math.min(1, landed.get() * 3), transform: [{ translateY: left * -120 }, { rotate: `${turn - left * 200}deg` }] };
  });
  return <Animated.View style={[styles.piece, { left: SIZE / 2 + x - 4, top: SIZE / 2 + y - 7, backgroundColor: color }, fall]} />;
}

const styles = StyleSheet.create({
  piece: { position: 'absolute', width: 8, height: 14, borderRadius: 3 },
});
