import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { useBadge } from '@/components/automation/trouble';
import { Glass, LIQUID } from '@/components/glass';
import { GlassTabs } from '@/components/glass-tabs';
import { usePageSpace } from '@/components/page';
import { TabSlider, type SliderTab } from '@/components/tab-slider';
import { TAB_ICONS } from '@/constants/tab-icons';
import { Corners } from '@/constants/theme';
import { badgeText } from '@/lib/unread';
import { usePalette } from '@/lib/use-palette';

const TABS: readonly SliderTab[] = [
  { name: 'dashboard', label: 'Dashboard', icon: TAB_ICONS.dashboard },
  { name: 'activity', label: 'Activity', icon: TAB_ICONS.activity },
  { name: 'budgets', label: 'Budgets', icon: TAB_ICONS.budgets },
  { name: 'settings', label: 'Settings', icon: TAB_ICONS.settings },
];

const FourTabs = LIQUID ? GlassTabs : TabSlider;

function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardWillShow', () => setUp(true));
    const hidden = Keyboard.addListener('keyboardWillHide', () => setUp(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return up;
}

export function NavBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const palette = usePalette();
  const { nav } = usePageSpace();
  const count = useBadge();
  const keyboardUp = useKeyboardUp();
  const current = state.routes[state.index]?.name;
  if (keyboardUp) return null;

  const open = (name: string) => {
    const route = state.routes.find((item) => item.name === name);
    if (!route) return;
    const press = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (current === name || press.defaultPrevented) return;
    navigateToTab(route.key);
  };

  return (
    <View pointerEvents="box-none" accessibilityRole="tablist" style={[styles.bar, { bottom: nav }]}>
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel={count ? `Alfred, ${count} unread` : 'Alfred'}
        accessibilityState={{ selected: current === 'index' }}
        onPress={() => {
          if (current !== 'index') void Haptics.selectionAsync();
          open('index');
        }}>
        <Glass interactive style={styles.alfred}>
          <View style={[styles.face, current === 'index' && { backgroundColor: palette.navSelected }]}>
            <Image source={require('@/assets/images/alfred.png')} style={styles.picture} />
          </View>
        </Glass>
        {count ? (
          <View style={[styles.badge, { backgroundColor: palette.danger }]}>
            <Text style={[styles.badgeText, { color: palette.onDanger }]}>{badgeText(count)}</Text>
          </View>
        ) : null}
      </Pressable>
      <FourTabs tabs={TABS} current={TABS.findIndex(({ name }) => name === current)} onOpen={open} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', gap: 10 },
  alfred: { width: 62, height: 62, borderRadius: 31, padding: 6 },
  face: { flex: 1, borderRadius: Corners.pill, alignItems: 'center', justifyContent: 'center' },
  picture: { width: 44, height: 44 },
  badge: { position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '700' },
});
