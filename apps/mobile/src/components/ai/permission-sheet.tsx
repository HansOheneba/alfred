import { Image } from 'expo-image';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { Button } from '@/components/button';
import { Corners } from '@/constants/theme';
import { giveAiPermission, notNowAi, useAiState } from '@/lib/ai-permission';
import { AI_TEXT, AI_TITLE } from '@/lib/ai-view';
import { useDark, usePalette } from '@/lib/use-palette';
import { openWebPage } from '@/lib/web-pages';

const GLOWS = { light: ['#a9f1e4', '#e3b8ff', '#b8b4ff'], dark: ['#12695f', '#6b2f9c', '#3a2b86'] };
const SPOTS = [{ cx: 60, cy: 20, rx: 170, ry: 110 }, { cx: 320, cy: 10, rx: 190, ry: 120 }, { cx: 190, cy: 0, rx: 210, ry: 130 }];
const SHOWN_BY_MS = 1000;

/** The one sheet askForAi opens. iOS refuses it, without a word, while a photo picker is still closing, so it's put up again until it shows. */
export function AiPermissionAsk() {
  const { asking } = useAiState();
  const [tries, setTries] = useState(0);
  const shown = useRef(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setInterval(() => !shown.current && setTries((count) => count + 1), SHOWN_BY_MS);
    return () => {
      clearInterval(timer);
      shown.current = false;
    };
  }, [asking]);
  return <AiPermissionSheet key={tries} open={asking} onShow={() => void (shown.current = true)} onAgree={() => void giveAiPermission()} onClose={notNowAi} />;
}

export function AiPermissionSheet({ open, onShow, onAgree, onClose }: { open: boolean; onShow?: () => void; onAgree: () => void; onClose: () => void }) {
  return (
    <AiSheet open={open} onShow={onShow} onClose={onClose}>
      <AskChoices onAgree={onAgree} onClose={onClose} />
    </AiSheet>
  );
}

export function AskChoices({ onAgree, onClose }: { onAgree: () => void; onClose: () => void }) {
  return (
    <>
      <AiChoices>
        <Button title="Agree" onPress={onAgree} />
        <Button title="Not now" kind="secondary" onPress={onClose} />
      </AiChoices>
      <AiNote text="Stop any time in Settings." />
    </>
  );
}

export const AiChoices = ({ children }: { children: ReactNode }) => <View style={styles.choices}>{children}</View>;

export function AiNote({ text }: { text: string }) {
  const palette = usePalette();
  return (
    <Text style={[styles.small, { color: palette.muted }]}>
      {text}{' '}
      <Text accessibilityRole="link" style={[styles.link, { color: palette.accent }]} onPress={() => openWebPage('privacy')}>
        Privacy policy
      </Text>
    </Text>
  );
}

/** Says who gets the data. What can be done about it goes under that. */
export function AiSheet({ open, onShow, onClose, children }: { open: boolean; onShow?: () => void; onClose: () => void; children: ReactNode }) {
  const palette = usePalette();
  const glows = GLOWS[useDark() ? 'dark' : 'light'];
  const id = useId();
  return (
    <Modal visible={open} transparent animationType="fade" onShow={onShow} onRequestClose={onClose}>
      <View style={styles.over}>
        <Pressable accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim }]} onPress={onClose} />
        <Animated.View entering={SlideInDown.duration(280)} accessibilityViewIsModal style={[styles.panel, { backgroundColor: palette.sheet }]}>
          <View pointerEvents="none" style={styles.glow}>
            <Svg width="100%" height="100%" viewBox="0 0 374 150" preserveAspectRatio="none">
              <Defs>
                {glows.map((color, index) => (
                  <RadialGradient key={color} id={`${id}${index}`} cx="50%" cy="50%" r="50%">
                    <Stop offset={0} stopColor={color} stopOpacity={0.9} />
                    <Stop offset={1} stopColor={color} stopOpacity={0} />
                  </RadialGradient>
                ))}
              </Defs>
              {SPOTS.map((spot, index) => (
                <Ellipse key={index} {...spot} fill={`url(#${id}${index})`} />
              ))}
            </Svg>
          </View>
          <Image source={require('@/assets/images/alfred-large.webp')} contentFit="contain" accessible={false} style={styles.face} />
          <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
            {AI_TITLE}
          </Text>
          <Text style={[styles.text, { color: palette.muted }]}>{AI_TEXT}</Text>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  over: { flex: 1, justifyContent: 'flex-end', padding: 8 },
  panel: { borderRadius: Corners.sheet, borderCurve: 'continuous', paddingHorizontal: 22, paddingTop: 22, paddingBottom: 24, overflow: 'hidden' },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 150 },
  face: { width: 92, height: 92, alignSelf: 'center' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', textAlign: 'center', paddingTop: 14 },
  text: { fontSize: 16, lineHeight: 22, textAlign: 'center', paddingTop: 6 },
  choices: { gap: 10, paddingTop: 24 },
  small: { fontSize: 13, lineHeight: 18, textAlign: 'center', paddingTop: 14 },
  link: { fontWeight: '600' },
});
