import * as Haptics from 'expo-haptics';
import { Image, type ImageSource } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, useManualGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Glass } from '@/components/glass';
import { Corners } from '@/constants/theme';
import { covered, EDGE, placeAt, stretch } from '@/lib/tab-slide';
import { usePalette } from '@/lib/use-palette';

export type SliderTab = { name: string; label: string; icon: { default: ImageSource; selected: ImageSource } };

const FOLLOW = { stiffness: 900, damping: 52, mass: 0.8 };
const LAND = { stiffness: 420, damping: 30, mass: 0.9 };
const LIFT = { stiffness: 500, damping: 26, mass: 0.7 };
const NO_FINGER = -1;

const tick = () => void Haptics.selectionAsync();

/** For phones without Liquid Glass: tabs under a pill that follows a finger. The tab it's over when the finger lifts is the one that opens. */
export function TabSlider({ tabs, current, onOpen }: { tabs: readonly SliderTab[]; /** -1 when none of these tabs is open. */ current: number; onOpen: (name: string) => void }) {
  const palette = usePalette();
  const count = tabs.length;
  const width = useSharedValue(0);
  const place = useSharedValue(Math.max(current, 0));
  const target = useSharedValue(Math.max(current, 0));
  const shown = useSharedValue(current < 0 ? 0 : 1);
  const lift = useSharedValue(0);
  const finger = useSharedValue(NO_FINGER);
  const home = useSharedValue(current);

  const openTab = (index: number) => onOpen(tabs[index].name);

  const settle = (index: number) => {
    'worklet';
    lift.set(withSpring(0, LIFT));
    shown.set(withTiming(index < 0 ? 0 : 1, { duration: 180 }));
    if (index < 0) return;
    target.set(index);
    place.set(withSpring(index, LAND));
  };

  useEffect(() => {
    home.set(current);
    if (finger.get() !== NO_FINGER) return;
    if (current >= 0) {
      target.set(current);
      place.set(shown.get() === 0 ? current : withSpring(current, LAND));
    }
    shown.set(withTiming(current < 0 ? 0 : 1, { duration: 180 }));
  }, [current, finger, home, place, shown, target]);

  const gesture = useManualGesture({
    onTouchesDown: (event) => {
      'worklet';
      if (finger.get() !== NO_FINGER) return;
      const touch = event.changedTouches[0];
      const next = placeAt(touch.x, width.get(), count);
      finger.set(touch.id);
      if (Math.round(next) !== home.get()) scheduleOnRN(tick);
      place.set(shown.get() === 0 ? next : withSpring(next, LAND));
      target.set(next);
      shown.set(withTiming(1, { duration: 120 }));
      lift.set(withSpring(1, LIFT));
    },
    onTouchesMove: (event) => {
      'worklet';
      const touch = event.changedTouches.find(({ id }) => id === finger.get());
      if (!touch) return;
      const next = placeAt(touch.x, width.get(), count);
      if (Math.round(next) !== Math.round(target.get())) scheduleOnRN(tick);
      target.set(next);
      place.set(withSpring(next, FOLLOW));
    },
    onTouchesUp: (event) => {
      'worklet';
      const touch = event.changedTouches.find(({ id }) => id === finger.get());
      if (!touch) return;
      const index = Math.round(placeAt(touch.x, width.get(), count));
      finger.set(NO_FINGER);
      settle(index);
      scheduleOnRN(openTab, index);
    },
    onTouchesCancel: () => {
      'worklet';
      if (finger.get() === NO_FINGER) return;
      finger.set(NO_FINGER);
      settle(home.get());
    },
  });

  const pill = useAnimatedStyle(() => {
    const each = (width.get() - EDGE * 2) / count;
    const wide = stretch(place.get(), target.get());
    return {
      width: Math.max(each, 0),
      opacity: shown.get(),
      transform: [{ translateX: place.get() * each }, { scaleX: 1 + 0.1 * lift.get() + wide }, { scaleY: 1 + 0.16 * lift.get() - wide * 0.4 }],
    };
  });

  return (
    <GestureHandlerRootView style={styles.fill}>
      <GestureDetector gesture={gesture}>
        <View style={styles.fill} onLayout={(event) => width.set(event.nativeEvent.layout.width)}>
          <Glass style={styles.bar}>
            <Animated.View pointerEvents="none" style={[styles.pill, { backgroundColor: palette.navSelected }, pill]} />
            {tabs.map((tab, index) => (
              <View
                key={tab.name}
                accessible
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: index === current }}
                accessibilityActions={[{ name: 'activate' }]}
                onAccessibilityAction={() => onOpen(tab.name)}
                style={styles.tab}>
                <TabIcon index={index} icon={tab.icon} place={place} shown={shown} lift={lift} />
              </View>
            ))}
          </Glass>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

function TabIcon({ index, icon, place, shown, lift }: { index: number; icon: SliderTab['icon'] } & Record<'place' | 'shown' | 'lift', SharedValue<number>>) {
  const palette = usePalette();
  const size = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.16 * lift.get() * covered(index, place.get()) }] }));
  const plain = useAnimatedStyle(() => ({ opacity: 1 - shown.get() * covered(index, place.get()) }));
  const lit = useAnimatedStyle(() => ({ opacity: shown.get() * covered(index, place.get()) }));
  return (
    <Animated.View style={size}>
      <Animated.View style={plain}>
        <Image source={icon.default} tintColor={palette.ink} style={styles.icon} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, lit]}>
        <Image source={icon.selected} tintColor={palette.accent} style={styles.icon} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { height: 62, flexDirection: 'row', borderRadius: 31, padding: EDGE },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', left: EDGE, top: EDGE, bottom: EDGE, borderRadius: Corners.pill },
  icon: { width: 26, height: 26 },
});
