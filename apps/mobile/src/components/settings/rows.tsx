import type { SFSymbol } from 'expo-symbols';
import { Children, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { RowLine } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import type { CategoryTone } from '@/lib/category-look';
import { usePalette, useTones } from '@/lib/use-palette';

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

export function PlainGroup({ title, inset = 51, children }: { title: string; inset?: number; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.groupTitle, { color: palette.muted }]}>
        {title}
      </Text>
      <View style={[styles.card, { backgroundColor: palette.surface2 }]}>
        {Children.toArray(children).map((child, index) => (
          <View key={index}>
            {index ? <RowLine inset={inset} /> : null}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

type RowProps = { icon: SFSymbol; tone?: CategoryTone; label: string; value?: string; spoken?: string; busy?: boolean; onPress: () => void };

export function PlainRow({ icon, tone, label, value, spoken, busy = false, onPress }: RowProps) {
  const palette = usePalette();
  const tones = useTones();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${spoken ?? value}` : label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.plain, pressed && { opacity: 0.6 }]}>
      <View style={tone ? [styles.disc, styles.toned, { backgroundColor: tones[tone].bg }] : styles.plainIcon}>
        <SymbolView name={icon} size={tone ? 17 : 19} weight="medium" tintColor={tone ? tones[tone].fg : palette.ink} />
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
  toned: { width: 34, height: 34, borderRadius: 17 },
  label: { flex: 1, fontSize: 17, lineHeight: 22 },
  short: { flex: 0 },
  value: { flexShrink: 1, fontSize: 16, lineHeight: 22, textAlign: 'right' },
  fill: { flex: 1 },
  group: { gap: 8 },
  groupTitle: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingHorizontal: 16 },
  card: { borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden' },
  plain: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 16, paddingVertical: 8 },
  plainIcon: { width: 23, alignItems: 'center' },
});
