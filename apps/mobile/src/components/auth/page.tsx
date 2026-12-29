import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Screen } from '@/components/money/screen';
import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

/** One sign-in page: `top` is a round button, or Alfred's face when there is none, and `bottom` stays above the keyboard. */
export function AuthPage({ title, text, top, bottom, children }: { title: string; text?: string; top?: ReactNode; bottom: ReactNode; children: ReactNode }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + (top ? 6 : 30), paddingBottom: Math.max(insets.bottom, Spacing.three) }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          alwaysBounceVertical={false}>
          <View style={top ? styles.under : styles.faced}>
            {top ? <View style={styles.top}>{top}</View> : null}
            <View style={top ? styles.heading : styles.face}>
              {top ? null : <Image source={require('@/assets/images/icon.png')} style={styles.picture} accessible={false} accessibilityIgnoresInvertColors />}
              <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
                {title}
              </Text>
              {text ? <Text style={[styles.text, { color: palette.muted }]}>{text}</Text> : null}
            </View>
            {children}
          </View>
          {bottom}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'space-between', gap: Spacing.four, paddingHorizontal: Spacing.three },
  under: { gap: Spacing.four },
  faced: { gap: 28 },
  top: { alignItems: 'flex-start' },
  face: { gap: Spacing.three },
  heading: { gap: 6 },
  picture: { width: 56, height: 56 },
  title: { fontSize: 34, lineHeight: 41, fontWeight: '700' },
  text: { fontSize: 16, lineHeight: 22 },
});
