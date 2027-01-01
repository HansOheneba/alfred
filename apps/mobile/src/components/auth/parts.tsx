import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { SymbolView } from '@/components/symbol';
import { Corners, Spacing } from '@/constants/theme';
import { PASSWORD_RULES, type Provider, type Words } from '@/lib/auth-view';
import { usePalette } from '@/lib/use-palette';
import { openWebPage } from '@/lib/web-pages';

export function TextLink({ title, onPress, disabled, side = 'center' }: { title: string; onPress: () => void; disabled: boolean; side?: 'flex-start' | 'center' | 'flex-end' }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.link, { alignSelf: side, opacity: pressed ? 0.5 : 1 }]}>
      <Text style={[styles.linkText, { color: palette.accent }]}>{title}</Text>
    </Pressable>
  );
}

export function Notice({ words }: { words: Extract<Words, { kind: 'card' }> }) {
  const palette = usePalette();
  return (
    <View accessible style={[styles.notice, { backgroundColor: palette.accentSoft }]}>
      <SymbolView name={words.icon} size={22} tintColor={palette.accent} style={styles.noticeIcon} />
      <View style={styles.noticeWords}>
        <Text style={[styles.linkText, { color: palette.ink }]}>{words.title}</Text>
        <Text style={[styles.small, { color: palette.muted }]}>{words.text}</Text>
      </View>
    </View>
  );
}

export function Tick({ title, done = true }: { title: string; done?: boolean }) {
  const palette = usePalette();
  const color = done ? palette.income : palette.muted;
  return (
    <View accessible accessibilityLabel={title} accessibilityState={{ checked: done }} style={styles.tick}>
      <SymbolView name={done ? 'checkmark' : 'circle'} size={done ? 15 : 13} weight="medium" tintColor={color} style={styles.tickIcon} />
      <Text style={[styles.tickText, { color }]}>{title}</Text>
    </View>
  );
}

export function PasswordTicks({ password }: { password: string }) {
  return (
    <View style={styles.ticks}>
      {PASSWORD_RULES.map((rule) => (
        <Tick key={rule.text} title={rule.text} done={rule.met(password)} />
      ))}
    </View>
  );
}

const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', apple: 'Apple' };

export function ProviderButtons({ providers, sending, disabled, onPress }: { providers: readonly Provider[]; sending: Provider | null; disabled: boolean; onPress: (provider: Provider) => void }) {
  const palette = usePalette();
  if (!providers.length) return null;
  return (
    <>
      <View style={styles.or} accessible={false}>
        <View style={[styles.rule, { backgroundColor: palette.line }]} />
        <Text style={[styles.small, { color: palette.muted }]}>or</Text>
        <View style={[styles.rule, { backgroundColor: palette.line }]} />
      </View>
      <View style={styles.providers}>
        {providers.map((provider) => (
          <Pressable
            key={provider}
            accessibilityRole="button"
            accessibilityState={{ disabled, busy: sending === provider }}
            disabled={disabled}
            onPress={() => onPress(provider)}
            style={({ pressed }) => [styles.provider, { borderColor: palette.lineStrong, opacity: pressed ? 0.7 : 1 }]}>
            {sending === provider ? <ActivityIndicator color={palette.ink} /> : provider === 'google' ? <GoogleMark /> : <SymbolView name="apple.logo" size={20} tintColor={palette.ink} />}
            <Text style={[styles.providerText, { color: palette.ink }]}>{`Continue with ${PROVIDER_NAMES[provider]}`}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

export function EntryFooter({ making, onSwitch, disabled }: { making: boolean; onSwitch: () => void; disabled: boolean }) {
  const palette = usePalette();
  const legal = [styles.legal, { color: palette.muted }];
  const page = (name: 'terms' | 'privacy', title: string) => (
    <Pressable accessibilityRole="link" onPress={() => openWebPage(name)} hitSlop={{ top: 7, bottom: 19, left: 4, right: 4 }}>
      <Text style={[styles.legal, styles.strong, { color: palette.accent }]}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={styles.footer}>
      <Pressable accessibilityRole="button" disabled={disabled} onPress={onSwitch} hitSlop={{ top: 17, bottom: 7, left: 12, right: 12 }}>
        <Text style={[styles.switch, { color: palette.muted }]}>
          {making ? 'Already have an account? ' : 'New to Alfred? '}
          <Text style={[styles.strong, { color: palette.accent }]}>{making ? 'Sign in' : 'Get started'}</Text>
        </Text>
      </Pressable>
      <View style={styles.legalRow}>
        <Text style={legal}>By continuing, you agree to the </Text>
        {page('terms', 'Terms')}
        <Text style={legal}> and </Text>
        {page('privacy', 'Privacy')}
        <Text style={legal}>.</Text>
      </View>
    </View>
  );
}

function GoogleMark() {
  return (
    <Svg viewBox="0 0 48 48" width={20} height={20}>
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  strong: { fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 19 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: Corners.card, borderCurve: 'continuous', paddingHorizontal: Spacing.three, paddingVertical: 14 },
  noticeIcon: { width: 24, height: 24 },
  noticeWords: { flex: 1 },
  ticks: { gap: 6, paddingLeft: 4 },
  tick: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  tickIcon: { width: 18, height: 18 },
  tickText: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  or: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 20 },
  rule: { flex: 1, height: 1 },
  providers: { gap: 10 },
  provider: { minHeight: 50, borderRadius: 25, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  providerText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  footer: { alignItems: 'center', gap: 14 },
  switch: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
  legalRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  legal: { fontSize: 13, lineHeight: 18 },
});
