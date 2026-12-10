import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { requestSignInCode } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/use-palette';

type Step = 'email' | 'code' | 'password';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sign in the way the web app does: an emailed code (Alfred's own /api/auth/otp
 * sends it, Supabase checks it) or a password. New accounts start on the web,
 * where the invite list lives.
 */
// The fields hold their own text and React only reads it (no `value` prop): writing the
// text back on every keystroke loses characters when they arrive quickly.
export default function SignInScreen() {
  const palette = usePalette();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const secondField = useRef<ComponentRef<typeof TextInput>>(null);

  const cleanEmail = email.trim().toLowerCase();
  const emailOk = EMAIL.test(cleanEmail);

  function fail(text: string) {
    setError(text);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }

  async function sendCode(again = false) {
    setBusy(true);
    setError('');
    setNotice('');
    const result = await requestSignInCode(cleanEmail);
    setBusy(false);
    if (!result.ok) return fail(result.text);
    setCode('');
    secondField.current?.clear();
    setStep('code');
    setNotice(again ? 'A new code is on its way.' : `We sent a code to ${cleanEmail}.`);
    setTimeout(() => secondField.current?.focus(), 50);
  }

  async function verifyCode() {
    setBusy(true);
    setError('');
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: cleanEmail, token: code.trim(), type: 'email' });
    setBusy(false);
    if (verifyError) return fail(verifyError.message);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }

  async function signInWithPassword() {
    setBusy(true);
    setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    setBusy(false);
    if (signInError) return fail(signInError.message);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }

  function goTo(next: Step) {
    setError('');
    setNotice('');
    setStep(next);
    if (next !== 'email') setTimeout(() => secondField.current?.focus(), 50);
  }

  const field = [styles.field, { backgroundColor: palette.surface2, color: palette.ink, borderColor: palette.line }];

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.bg }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Image source={require('@/assets/images/icon.png')} style={styles.logo} accessibilityIgnoresInvertColors />
          <Text style={[styles.title, { color: palette.ink }]}>Sign in to Alfred</Text>
          <Text style={[styles.subtitle, { color: palette.muted }]}>
            {step === 'code' ? notice || 'Enter the code from your email.' : 'Your money, in one conversation.'}
          </Text>

          <View style={styles.form}>
            <TextInput
              style={[field, step !== 'email' && { color: palette.muted }]}
              onChangeText={setEmail}
              editable={step === 'email' && !busy}
              placeholder="Email"
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="username"
              returnKeyType="next"
              autoFocus
              onSubmitEditing={() => emailOk && sendCode()}
              accessibilityLabel="Email"
            />

            {step === 'code' ? (
              <TextInput
                ref={secondField}
                style={[field, styles.code]}
                onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 8))}
                maxLength={8}
                placeholder="Code"
                placeholderTextColor={palette.muted}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                editable={!busy}
                onSubmitEditing={() => code.length >= 6 && verifyCode()}
                accessibilityLabel="Sign-in code"
              />
            ) : null}

            {step === 'password' ? (
              <TextInput
                ref={secondField}
                style={field}
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor={palette.muted}
                secureTextEntry
                textContentType="password"
                autoComplete="current-password"
                editable={!busy}
                returnKeyType="go"
                onSubmitEditing={() => password && signInWithPassword()}
                accessibilityLabel="Password"
              />
            ) : null}

            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}

            {step === 'email' ? (
              <>
                <Button title="Email me a code" onPress={() => sendCode()} busy={busy} disabled={!emailOk} />
                <Button title="Use a password instead" kind="plain" onPress={() => goTo('password')} disabled={!emailOk || busy} />
              </>
            ) : null}
            {step === 'code' ? (
              <>
                <Button title="Sign in" onPress={verifyCode} busy={busy} disabled={code.length < 6} />
                <Button title="Send a new code" kind="plain" onPress={() => sendCode(true)} disabled={busy} />
                <Button title="Use a different email" kind="plain" onPress={() => goTo('email')} disabled={busy} />
              </>
            ) : null}
            {step === 'password' ? (
              <>
                <Button title="Sign in" onPress={signInWithPassword} busy={busy} disabled={!password} />
                <Button title="Email me a code instead" kind="plain" onPress={() => sendCode()} disabled={busy} />
                <Button title="Use a different email" kind="plain" onPress={() => goTo('email')} disabled={busy} />
              </>
            ) : null}
          </View>

          <Text style={[styles.footer, { color: palette.muted }]}>
            New to Alfred?{' '}
            <Text style={{ color: palette.accent }} onPress={() => Linking.openURL(`${API_URL}/signup`)}>
              Sign up on the web
            </Text>
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, padding: Spacing.four, paddingTop: Spacing.five, gap: Spacing.two },
  logo: { width: 64, height: 64, borderRadius: 16, marginBottom: Spacing.three },
  title: { fontSize: 30, fontWeight: '700' },
  subtitle: { fontSize: 16, lineHeight: 22 },
  form: { gap: Spacing.three, marginTop: Spacing.four },
  field: { minHeight: 50, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, fontSize: 17 },
  code: { fontSize: 22, letterSpacing: 6, fontVariant: ['tabular-nums'] },
  error: { color: '#d92d20', fontSize: 15, lineHeight: 20 },
  footer: { textAlign: 'center', fontSize: 15, marginTop: 'auto', paddingTop: Spacing.four },
});
