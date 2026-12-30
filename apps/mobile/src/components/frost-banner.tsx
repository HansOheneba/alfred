import { Image } from 'expo-image';
import { useId } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { useDark } from '@/lib/use-palette';

/** Placed from the banner's top middle, so they stay centred at any width. */
const ART = {
  text: { source: require('@/assets/images/banners/text.webp'), width: 163, height: 143, top: 4, left: -94 },
  jar: { source: require('@/assets/images/banners/jar.webp'), width: 100, height: 164, top: -13, left: -50 },
} as const;

const LOOKS = {
  light: { base: '#f1edff', glows: ['#a9f1e4', '#e3b8ff', '#b8b4ff'], ink: '#1d1640', button: '#6941c6', buttonInk: '#ffffff', close: 'rgba(255, 255, 255, 0.55)' },
  dark: { base: '#1a1430', glows: ['#12695f', '#6b2f9c', '#3a2b86'], ink: '#ffffff', button: '#ffffff', buttonInk: '#1d1640', close: 'rgba(255, 255, 255, 0.16)' },
} as const;

const GLOWS = [
  { cx: 76, cy: 25, rx: 190, ry: 130 },
  { cx: 308, cy: 40, rx: 220, ry: 160 },
  { cx: 197, cy: 224, rx: 260, ry: 160 },
] as const;

type Props = {
  art: keyof typeof ART;
  title: string;
  action: string;
  onAction: () => void;
  onClose: () => void;
  /** Tapping anywhere else on the banner. */
  onPress: () => void;
  /** What that tap does, when it isn't the button's own action. */
  pressLabel?: string;
  busy?: boolean;
};

export function FrostBanner({ art, title, action, onAction, onClose, onPress, pressLabel, busy = false }: Props) {
  const look = LOOKS[useDark() ? 'dark' : 'light'];
  const { source, ...placed } = ART[art];
  return (
    <View style={styles.banner}>
      <Pressable accessible={pressLabel !== undefined} accessibilityRole="button" accessibilityLabel={pressLabel} disabled={busy} onPress={onPress} style={[StyleSheet.absoluteFill, styles.back, { backgroundColor: look.base }]}>
        <Glows colors={look.glows} />
      </Pressable>
      <View pointerEvents="none" style={styles.middle}>
        <Image source={source} accessible={false} accessibilityIgnoresInvertColors style={[styles.art, placed]} />
      </View>
      <View pointerEvents="box-none" style={styles.foot}>
        <Text pointerEvents="none" accessibilityRole="header" style={[styles.title, { color: look.ink }]}>
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          hitSlop={4}
          onPress={onAction}
          style={({ pressed }) => [styles.button, { backgroundColor: look.button, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={[styles.action, { color: look.buttonInk, opacity: busy ? 0 : 1 }]}>{action}</Text>
          {busy ? <ActivityIndicator color={look.buttonInk} style={StyleSheet.absoluteFill} /> : null}
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Not now" disabled={busy} hitSlop={10} onPress={onClose} style={({ pressed }) => [styles.close, { backgroundColor: look.close, opacity: pressed ? 0.6 : 1 }]}>
        <SymbolView name="xmark" size={11} weight="bold" tintColor={look.ink} />
      </Pressable>
    </View>
  );
}

function Glows({ colors }: { colors: readonly string[] }) {
  const id = useId();
  return (
    <Svg width="100%" height="100%" viewBox="0 0 358 224" preserveAspectRatio="none">
      <Defs>
        {colors.map((color, index) => (
          <RadialGradient key={index} id={`${id}${index}`} cx="50%" cy="50%" r="50%">
            <Stop offset={0} stopColor={color} stopOpacity={1} />
            <Stop offset={1} stopColor={color} stopOpacity={0} />
          </RadialGradient>
        ))}
      </Defs>
      {GLOWS.map((glow, index) => (
        <Ellipse key={index} {...glow} fill={`url(#${id}${index})`} />
      )).reverse()}
    </Svg>
  );
}

const styles = StyleSheet.create({
  banner: { minHeight: 224, justifyContent: 'flex-end' },
  back: { borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden' },
  middle: { position: 'absolute', top: 0, left: '50%' },
  art: { position: 'absolute' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 156, paddingHorizontal: 18, paddingBottom: 18 },
  title: { flex: 1, fontSize: 19, lineHeight: 23, fontWeight: '700', letterSpacing: -0.4 },
  button: { minHeight: 40, borderRadius: 20, paddingHorizontal: 18, justifyContent: 'center' },
  action: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  close: { position: 'absolute', top: 10, right: 10, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
