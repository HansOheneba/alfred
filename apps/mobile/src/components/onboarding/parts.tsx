import { Image } from 'expo-image';
import type { SFSymbol } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/round-button';
import { SymbolView } from '@/components/symbol';
import { Corners, Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function StepScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const listeners = [Keyboard.addListener('keyboardWillShow', () => setUp(true)), Keyboard.addListener('keyboardWillHide', () => setUp(false))];
    return () => listeners.forEach((listener) => listener.remove());
  }, []);
  return up;
}

/** Room under the last button. Above the keyboard there's no home indicator to clear. */
export function useFoot(): { keyboardUp: boolean; foot: number } {
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardUp();
  return { keyboardUp, foot: keyboardUp ? Spacing.three : Math.max(insets.bottom, Spacing.three) };
}

export function StepPage({ footer, children }: { footer: ReactNode; children: ReactNode }) {
  const { foot } = useFoot();
  return (
    <View style={styles.page}>
      <StepScroll>{children}</StepScroll>
      <View style={[styles.footer, { paddingBottom: foot }]}>{footer}</View>
    </View>
  );
}

export function StepHeader({ count, index, onBack, trailing }: { count: number; index: number; onBack: (() => void) | null; trailing?: { title: string; onPress: () => void; disabled: boolean } }) {
  const palette = usePalette();
  return (
    <View style={styles.header}>
      <View style={styles.side}>{onBack ? <BackButton onPress={onBack} /> : null}</View>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${index + 1} of ${count}`} style={styles.dots}>
        {Array.from({ length: count }, (_, dot) => (
          <Dot key={dot} now={dot === index} color={dot <= index ? palette.accent : palette.lineStrong} />
        ))}
      </View>
      <View style={[styles.side, styles.end]}>
        {trailing ? (
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: trailing.disabled }} disabled={trailing.disabled} hitSlop={12} onPress={trailing.onPress} style={({ pressed }) => ({ opacity: trailing.disabled ? 0.35 : pressed ? 0.5 : 1 })}>
            <Text style={[styles.trailing, { color: palette.accent }]}>{trailing.title}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Dot({ now, color }: { now: boolean; color: string }) {
  const still = useReducedMotion();
  return <Animated.View style={[styles.dot, { width: now ? 20 : 6, backgroundColor: color, transitionProperty: ['width', 'backgroundColor'], transitionDuration: still ? 0 : 260 }]} />;
}

/** Comes in after `after` others, a beat apart, as if said next. */
export function Arrive({ after = 0, children }: { after?: number; children: ReactNode }) {
  return <Animated.View entering={FadeInDown.duration(280).delay(after * 110).withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] })}>{children}</Animated.View>;
}

export function AlfredSays({ said, face = true, children }: { said: string; face?: boolean; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.says}>
      <View style={styles.face}>{face ? <Face size={32} /> : null}</View>
      <View accessible accessibilityLabel={`Alfred: ${said}`} style={[styles.bubble, styles.theirs, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Text style={[styles.words, { color: palette.ink }]}>{children}</Text>
      </View>
    </View>
  );
}

export function YouSaid({ children }: { children: string }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={`You: ${children}`} style={[styles.bubble, styles.yours, { backgroundColor: palette.accent, borderColor: palette.accent }]}>
      <Text style={[styles.words, { color: palette.accentInk }]}>{children}</Text>
    </View>
  );
}

export const Strong = ({ children }: { children: string }) => <Text style={styles.strong}>{children}</Text>;

export function Face({ size }: { size: number }) {
  return <Image source={require('@/assets/images/alfred.png')} style={{ width: size, height: size }} accessible={false} accessibilityIgnoresInvertColors />;
}

export function Card({ children }: { children: ReactNode }) {
  const palette = usePalette();
  return <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>{children}</View>;
}

/** A picture, two lines and room for a mark, with a line under all but the last. */
export function Row({ picture, title, detail, strong = false, last = false, children }: { picture: ReactNode; title: string; detail?: string; strong?: boolean; last?: boolean; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.row}>
      {picture}
      <View style={[styles.rowText, !last && { borderBottomWidth: 1, borderBottomColor: palette.line }]}>
        <View style={styles.rowWords}>
          <Text style={[styles.rowTitle, strong && styles.strong, { color: palette.ink }]}>{title}</Text>
          {detail ? <Text style={[styles.rowDetail, { color: palette.muted }]}>{detail}</Text> : null}
        </View>
        {children}
      </View>
    </View>
  );
}

export function Disc({ icon, color, background, size = 40 }: { icon: SFSymbol; color: string; background: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: background, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name={icon} size={size / 2} tintColor={color} />
    </View>
  );
}

export function Notice({ time, text, raised = false }: { time: string; text: string; raised?: boolean }) {
  const palette = usePalette();
  return (
    <View accessible style={[styles.notice, { backgroundColor: raised ? palette.surface : palette.surface2 }]}>
      <Face size={36} />
      <View style={styles.noticeText}>
        <View style={styles.noticeTop}>
          <Text style={[styles.noticeName, { color: palette.ink }]}>Alfred</Text>
          <Text style={[styles.noticeTime, { color: palette.muted }]}>{time}</Text>
        </View>
        <Text style={[styles.noticeWords, { color: palette.ink }]}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: Spacing.three, paddingTop: 14, paddingBottom: Spacing.three, gap: 14 },
  footer: { paddingHorizontal: Spacing.three, gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: Spacing.three },
  side: { width: 72, alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  trailing: { fontSize: 17, lineHeight: 22 },
  dots: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  dot: { height: 6, borderRadius: 3 },
  says: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  face: { width: 32 },
  bubble: { maxWidth: 280, flexShrink: 1, paddingHorizontal: 15, paddingVertical: 11, borderWidth: 1, borderRadius: Corners.card, borderCurve: 'continuous' },
  theirs: { borderBottomLeftRadius: Corners.tail },
  yours: { alignSelf: 'flex-end', borderBottomRightRadius: Corners.tail },
  words: { fontSize: 16, lineHeight: 22 },
  strong: { fontWeight: '600' },
  card: { marginTop: 6, borderWidth: 1, borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden', paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: Spacing.three },
  rowText: { flex: 1, minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: Spacing.three, paddingVertical: 10 },
  rowWords: { flex: 1 },
  rowTitle: { fontSize: 17, lineHeight: 22 },
  rowDetail: { fontSize: 14, lineHeight: 19 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: Corners.card, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 12 },
  noticeText: { flex: 1 },
  noticeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  noticeName: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  noticeTime: { fontSize: 13, lineHeight: 18 },
  noticeWords: { fontSize: 15, lineHeight: 20 },
});
