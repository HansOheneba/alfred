import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { EmailField, PasswordField } from '@/components/auth/fields';
import { AuthPage } from '@/components/auth/page';
import { EntryFooter, Notice, ProviderButtons, TextLink, Tick } from '@/components/auth/parts';
import { Button } from '@/components/button';
import { OtpInput } from '@/components/otp-input';
import { BackButton, CloseButton } from '@/components/round-button';
import { cleanEmail, CODE_LENGTH, emailOk, PROVIDERS, SHORTEST_PASSWORD, wordsFor, type Entry, type Flow, type Provider, type Step } from '@/lib/auth-view';
import { usePalette } from '@/lib/use-palette';

type Props = {
  flow: Flow;
  onEmail: (email: string) => void;
  onEdited: () => void;
  onGo: (to: Entry) => void;
  onBack: () => void;
  onSendCode: () => void;
};

function told({ problem }: Flow) {
  const words = problem ? wordsFor(problem) : null;
  return { card: words?.kind === 'card' ? <Notice words={words} /> : null, line: words?.kind === 'line' ? words.text : null };
}

const retry = (flow: Flow, title: string) => (flow.problem === 'offline' ? 'Try again' : title);

export function EntryStep({ flow, at, onEmail, onEdited, onGo, onSendCode, onPassword, onProvider }: Props & {
  at: 'create' | 'return' | 'password';
  onPassword: (password: string) => void;
  onProvider: (provider: Provider) => void;
}) {
  const [password, setPassword] = useState('');
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const { card, line } = told(flow);
  const busy = flow.sending !== null;
  const making = at === 'create';
  const withPassword = at === 'password';
  const badEmail = flow.problem === 'bad-email';
  const submit = withPassword ? () => onPassword(password) : onSendCode;
  return (
    <AuthPage title={making ? 'Create an account' : 'Welcome back'} bottom={<EntryFooter making={making} disabled={busy} onSwitch={() => onGo(making ? 'return' : 'create')} />}>
      <View style={styles.form}>
        <EmailField value={flow.email} onChangeText={onEmail} onSubmitEditing={withPassword ? () => passwordField.current?.focus() : submit} returnKeyType={withPassword ? 'next' : 'send'} wrong={badEmail} problem={withPassword && !badEmail ? null : line} />
        {withPassword ? (
          <View style={styles.password}>
            <PasswordField
              ref={passwordField}
              value={password}
              onChangeText={(typed) => {
                setPassword(typed);
                onEdited();
              }}
              onSubmitEditing={submit}
              autoFocus={emailOk(flow.email)}
              wrong={flow.problem === 'wrong-password' || flow.problem === 'no-password'}
              problem={badEmail ? null : line}
            />
            <TextLink title="Forgot password?" side="flex-end" disabled={busy} onPress={() => onGo('forgot')} />
          </View>
        ) : null}
        {card}
        <Button title={retry(flow, withPassword ? 'Sign in' : 'Send me a code')} busy={flow.sending === 'code' || flow.sending === 'sign-in'} disabled={flow.sending === 'google' || flow.sending === 'apple'} onPress={submit} />
        <ProviderButtons providers={PROVIDERS} sending={flow.sending === 'google' || flow.sending === 'apple' ? flow.sending : null} disabled={busy} onPress={onProvider} />
        {making ? null : <TextLink title={withPassword ? 'Use an email code instead' : 'Sign in with a password'} disabled={busy} onPress={() => onGo(withPassword ? 'return' : 'password')} />}
      </View>
    </AuthPage>
  );
}

export function ForgotStep({ flow, onEmail, onBack, onSendCode }: Props) {
  const { card, line } = told(flow);
  return (
    <AuthPage
      title="Forgot password?"
      text="Alfred will email you a code. Then you can set a new password."
      top={<BackButton onPress={onBack} />}
      bottom={<Button title={retry(flow, 'Send me a code')} busy={flow.sending !== null} onPress={onSendCode} />}>
      <EmailField value={flow.email} onChangeText={onEmail} onSubmitEditing={onSendCode} returnKeyType="send" wrong={flow.problem === 'bad-email'} problem={line} />
      {card}
    </AuthPage>
  );
}

const CODE_BUTTON = { create: 'Create account', return: 'Sign in', forgot: 'Continue' };

export function CodeStep({ flow, step, onEdited, onBack, onSendCode, onCode }: Props & { step: Extract<Step, { at: 'code' }>; onCode: (code: string) => void }) {
  const palette = usePalette();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const [typed, setTyped] = useState({ round: step.round, code: '' });
  const code = typed.round === step.round ? typed.code : '';
  const { card, line } = told(flow);
  const refused = flow.problem === 'wrong-code';
  const ready = code.length === CODE_LENGTH && !refused;

  useEffect(() => field.current?.focus(), [step.round]);

  function change(next: string) {
    if (flow.sending || next === code) return;
    setTyped({ round: step.round, code: next });
    onEdited();
    if (next.length === CODE_LENGTH) onCode(next);
  }

  return (
    <AuthPage
      title="Check your email"
      text={cleanEmail(flow.email)}
      top={<BackButton onPress={onBack} />}
      bottom={
        ready ? (
          <Button title={retry(flow, CODE_BUTTON[step.for])} busy={flow.sending === 'sign-in'} disabled={flow.sending === 'resend'} onPress={() => onCode(code)} />
        ) : (
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: true }} disabled style={[styles.waiting, { backgroundColor: palette.surface2 }]}>
            <Text style={[styles.waitingText, { color: palette.muted }]}>{CODE_BUTTON[step.for]}</Text>
          </Pressable>
        )
      }>
      <View style={styles.code}>
        <OtpInput ref={field} value={code} onChange={change} refused={refused} />
        {card}
        <View>
          {line ? <Text style={[styles.line, { color: palette.danger }]}>{line}</Text> : null}
          {step.resend === 'waiting' ? (
            <View style={styles.sent}>
              <Tick title="A new code is on its way." />
            </View>
          ) : (
            <TextLink title="Send a new code" side="flex-start" disabled={flow.sending !== null} onPress={onSendCode} />
          )}
        </View>
      </View>
    </AuthPage>
  );
}

export function NewPasswordStep({ flow, onEdited, onSave, onClose }: Pick<Props, 'flow' | 'onEdited'> & { onSave: (password: string) => void; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const { card, line } = told(flow);
  const stuck = flow.problem === 'cannot-save';
  const save = stuck ? onClose : () => onSave(password);
  return (
    <AuthPage title="Set a new password" top={<CloseButton onPress={onClose} />} bottom={<Button title={stuck ? 'Continue' : retry(flow, 'Save password')} busy={flow.sending === 'save'} onPress={save} />}>
      <View style={styles.fresh}>
        <PasswordField
          fresh
          value={password}
          onChangeText={(typed) => {
            setPassword(typed);
            onEdited();
          }}
          onSubmitEditing={save}
          autoFocus
          wrong={flow.problem === 'short-password' || flow.problem === 'long-password'}
          problem={line}
        />
        <View style={styles.rule}>
          <Tick title={`At least ${SHORTEST_PASSWORD} characters`} done={password.length >= SHORTEST_PASSWORD} />
        </View>
      </View>
      {card}
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  password: { gap: 4 },
  code: { gap: 12 },
  line: { fontSize: 15, lineHeight: 20 },
  sent: { minHeight: 44, justifyContent: 'center' },
  waiting: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  waitingText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  fresh: { gap: 10 },
  rule: { paddingLeft: 4 },
});
