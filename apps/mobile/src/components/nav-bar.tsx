import * as Haptics from 'expo-haptics';
import { Image, type ImageSource } from 'expo-image';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { useBadge } from '@/components/automation/trouble';
import { Glass } from '@/components/glass';
import { usePageSpace } from '@/components/page';
import { TAB_ICONS } from '@/constants/tab-icons';
import { Corners } from '@/constants/theme';
import { badgeText } from '@/lib/unread';
import { usePalette } from '@/lib/use-palette';

const TABS: Record<string, { label: string; icon: { default: ImageSource; selected: ImageSource } }> = {
  dashboard: { label: 'Dashboard', icon: TAB_ICONS.dashboard },
  activity: { label: 'Activity', icon: TAB_ICONS.activity },
  budgets: { label: 'Budgets', icon: TAB_ICONS.budgets },
  settings: { label: 'Settings', icon: TAB_ICONS.settings },
};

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

  const open = (name: string) => () => {
    const route = state.routes.find((item) => item.name === name);
    if (!route) return;
    const press = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (current === name || press.defaultPrevented) return;
    void Haptics.selectionAsync();
    navigateToTab(route.key);
  };

  return (
    <View pointerEvents="box-none" accessibilityRole="tablist" style={[styles.bar, { bottom: nav }]}>
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel={count ? `Alfred, ${count} unread` : 'Alfred'}
        accessibilityState={{ selected: current === 'index' }}
        onPress={open('index')}>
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
      <Glass style={styles.tabs}>
        {Object.entries(TABS).map(([name, tab]) => {
          const on = current === name;
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: on }}
              onPress={open(name)}
              style={({ pressed }) => [styles.tab, on && { backgroundColor: palette.navSelected }, pressed && styles.pressed]}>
              <Image source={on ? tab.icon.selected : tab.icon.default} tintColor={on ? palette.accent : palette.ink} style={styles.icon} />
            </Pressable>
          );
        })}
      </Glass>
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
  tabs: { flex: 1, height: 62, flexDirection: 'row', borderRadius: 31, padding: 6 },
  tab: { flex: 1, borderRadius: Corners.pill, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 26, height: 26 },
  pressed: { opacity: 0.6 },
});
