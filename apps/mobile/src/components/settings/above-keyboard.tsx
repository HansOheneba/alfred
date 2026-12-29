import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Keyboard, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { motionReduced } from '@/lib/accessibility';

/** A Sheet's footer that rises with the keyboard, so its button is never behind it. */
export function AboveKeyboard({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const [room] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const move = (toValue: number, duration: number) => Animated.timing(room, { toValue, duration: motionReduced() ? 0 : duration, useNativeDriver: false }).start();
    const shown = Keyboard.addListener('keyboardWillShow', ({ endCoordinates, duration }) => move(Math.max(0, endCoordinates.height - Math.max(bottom, Spacing.three) + 12), duration));
    const hidden = Keyboard.addListener('keyboardWillHide', ({ duration }) => move(0, duration));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [room, bottom]);
  return (
    <View>
      {children}
      <Animated.View style={{ height: room }} />
    </View>
  );
}
