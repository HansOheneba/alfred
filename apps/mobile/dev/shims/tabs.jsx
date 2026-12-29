import { Image, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { SymbolView } from './symbols';

const BAR = 62;
const GAP = 21;

function Icon({ icon, color }) {
  if (!icon) return null;
  if (icon.sf) return <SymbolView name={icon.sf} size={24} tintColor={color} />;
  return icon.src ? <Image source={icon.src} style={styles.icon} tintColor={color} /> : null;
}

/** The iOS 26 floating tab bar, near enough to line screens up. The real one is the system's. */
export function NativeTabsView({ tabs, focusedIndex, tintColor, onTabChange }) {
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const ink = dark ? '#f5f5f7' : '#1d1c27';
  const inside = { ...insets, bottom: BAR + GAP };
  return (
    <View style={styles.fill}>
      <SafeAreaInsetsContext.Provider value={inside}>
        {tabs.map((tab, index) => (
          <View key={tab.routeKey ?? tab.name} style={[styles.fill, index !== focusedIndex && styles.gone]}>
            {tab.contentRenderer()}
          </View>
        ))}
      </SafeAreaInsetsContext.Provider>
      <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: dark ? 'rgba(38,38,40,0.86)' : 'rgba(255,255,255,0.86)', borderColor: dark ? '#ffffff1f' : '#00000014' }]}>
        {tabs.map((tab, index) => {
          const on = index === focusedIndex;
          const color = on ? (tab.options.selectedIconColor ?? tintColor ?? ink) : ink;
          const { badgeValue, icon, selectedIcon, title } = tab.options;
          return (
            <Pressable
              key={tab.routeKey ?? tab.name}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={title ?? tab.name}
              onPress={() => onTabChange({ selectedKey: tab.name, provenance: 0, isNativeAction: true })}
              style={[styles.tab, on && { backgroundColor: dark ? '#ffffff1f' : '#0000000f' }]}>
              <Icon icon={(on && selectedIcon) || icon} color={color} />
              <Text numberOfLines={1} style={[styles.label, { color }]}>
                {title ?? tab.name}
              </Text>
              {badgeValue ? <Text style={styles.badge}>{badgeValue}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  gone: { display: 'none' },
  bar: {
    position: 'absolute', left: GAP, right: GAP, bottom: GAP, height: BAR, borderRadius: BAR / 2, borderWidth: StyleSheet.hairlineWidth, padding: 4,
    flexDirection: 'row', backdropFilter: 'blur(20px)', boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
  },
  tab: { flex: 1, borderRadius: 27, alignItems: 'center', justifyContent: 'center', gap: 2 },
  icon: { width: 24, height: 24, resizeMode: 'contain' },
  label: { fontSize: 10, fontWeight: '500' },
  badge: {
    position: 'absolute', top: 3, left: '56%', minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, overflow: 'hidden',
    backgroundColor: '#ff3b30', color: '#ffffff', fontSize: 12, lineHeight: 18, textAlign: 'center',
  },
});
