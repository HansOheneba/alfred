import type { SFSymbol } from 'expo-symbols';
import { Children, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { RowLine } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { usePalette } from '@/lib/use-palette';

export function Chevron() {
  return <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={usePalette().muted} />;
}

export function Disc({ icon, size = 40, accent = false }: { icon: SFSymbol; size?: number; accent?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: accent ? palette.accentSoft : palette.surface2 }]}>
      <SymbolView name={icon} size={size * 0.47} weight="medium" tintColor={accent ? palette.accent : palette.ink} />
    </View>
  );
}

export function SettingsRow({ icon, label, value, spoken, onPress }: { icon: SFSymbol; label: string; value?: string | null; spoken?: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${spoken ?? value}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.surface2 }]}>
      <Disc icon={icon} />
      <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
      {value ? (
        <Text numberOfLines={1} style={[styles.value, { color: palette.muted }]}>
          {value}
        </Text>
      ) : null}
      <Chevron />
    </Pressable>
  );
}

export function PlainGroup({ title, children }: { title: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.groupTitle, { color: palette.muted }]}>
        {title}
      </Text>
      <View style={[styles.card, { backgroundColor: palette.surface2 }]}>
        {Children.toArray(children).map((child, index) => (
          <View key={index}>
            {index ? <RowLine inset={51} /> : null}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

export function PlainRow({ icon, label, value, busy = false, onPress }: { icon: SFSymbol; label: string; value?: string; busy?: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.plain, pressed && { opacity: 0.6 }]}>
      <View style={styles.plainIcon}>
        <SymbolView name={icon} size={19} weight="medium" tintColor={palette.ink} />
      </View>
      <Text style={[styles.label, value !== undefined && styles.short, { color: palette.ink }]}>{label}</Text>
      {value !== undefined ? (
        <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.value, styles.fill, { color: palette.muted }]}>
          {value}
        </Text>
      ) : null}
      {busy ? <ActivityIndicator size="small" color={palette.muted} /> : <Chevron />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 4, paddingVertical: 6, borderRadius: 12 },
  label: { flex: 1, fontSize: 17, lineHeight: 22 },
  short: { flex: 0 },
  value: { flexShrink: 1, fontSize: 16, lineHeight: 22, textAlign: 'right' },
  fill: { flex: 1 },
  group: { gap: 8 },
  groupTitle: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingHorizontal: 16 },
  card: { borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden' },
  plain: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 16, paddingVertical: 8 },
  plainIcon: { width: 23, alignItems: 'center' },
});
