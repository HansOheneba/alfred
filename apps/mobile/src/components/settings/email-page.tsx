import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { RowLine } from '@/components/money/parts';
import { AboveKeyboard } from '@/components/settings/above-keyboard';
import { CodeStep } from '@/components/settings/code-step';
import { Done } from '@/components/settings/done';
import { Field } from '@/components/settings/fields';
import type { SheetPage } from '@/components/settings/sheet-page';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { newEmailReady } from '@/lib/account-view';
import { cleanEmail, CODE_LENGTH } from '@/lib/auth-view';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/use-palette';
import { useEdit, write, type WriteResult } from '@/lib/write';

type Step = 'typing' | 'current' | 'new' | 'changed';
const START = { step: 'typing' as Step, email: '', code: '', round: 0 };

const ask = (body: { email: string; code?: string }) => write<{ step: 'current' | 'new' }>('/api/account/email', 'POST', body, 'Couldn’t send a code');

async function confirmNew(email: string, token: string): Promise<WriteResult<true>> {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email_change' });
  if (!error) return { ok: true, body: true };
  return { ok: false, text: /expired|invalid/i.test(error.message) ? 'That code didn’t work. Check it or send a new one.' : 'Couldn’t change your email' };
}

export function useEmailPage({ current, onBack, onChanged }: { current: string; onBack: () => void; onChanged: () => void }): SheetPage & { restart: () => void } {
  const { edit, run, reset } = useEdit();
  const [flow, setFlow] = useState(START);
  const [from, setFrom] = useState(current);
  const { step, email, code, round } = flow;
  const busy = edit.status === 'saving';
  const problem = edit.status === 'failed' ? edit.text : null;
  const restart = () => {
    reset();
    setFlow(START);
    setFrom(current);
  };

  const send = async () => {
    if (await run(() => ask({ email }))) setFlow((now) => ({ ...now, step: 'current', code: '', round: now.round + 1 }));
  };
  const go = async (typed: string) => {
    if (busy) return;
    if (step === 'current') {
      if (await run(() => ask({ email, code: typed }))) setFlow((now) => ({ ...now, step: 'new', code: '', round: now.round + 1 }));
    } else if (await run(() => confirmNew(email, typed))) {
      setFlow((now) => ({ ...now, step: 'changed' }));
      onChanged();
    }
  };
  const back = { title: 'Back', disabled: busy, onPress: () => (step === 'typing' ? onBack() : (reset(), setFlow((now) => ({ ...now, step: 'typing', code: '' })))) };

  if (step === 'changed') {
    return { title: 'Change email', restart, content: <Changed email={email} />, footer: <Button title="Done" onPress={onBack} /> };
  }
  if (step === 'typing') {
    const ready = newEmailReady(email, from);
    return {
      title: 'Change email',
      restart,
      leading: back,
      content: (
        <Field
          label="New email"
          value={email}
          onChangeText={(typed) => {
            reset();
            setFlow((now) => ({ ...now, email: cleanEmail(typed) }));
          }}
          onSubmitEditing={() => ready && void send()}
          autoFocus
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          returnKeyType="send"
          submitBehavior="submit"
          maxLength={320}
          note={problem ? { text: problem, tone: 'bad' } : { text: `First we send a code to ${from}, then another to your new email.`, tone: 'plain' }}
        />
      ),
      footer: (
        <AboveKeyboard>
          <Button title="Send code" kind={ready ? 'primary' : 'secondary'} busy={busy} disabled={!ready} onPress={() => void send()} />
        </AboveKeyboard>
      ),
    };
  }
  return {
    title: 'Change email',
    restart,
    leading: back,
    content: (
      <>
        <Steps from={from} to={email} step={step} />
        <CodeStep
          label={step === 'current' ? `Code from ${from}` : 'Code from your new email'}
          round={round}
          code={code}
          problem={problem}
          busy={busy}
          onResend={() => void send()}
          onChange={(typed) => {
            reset();
            setFlow((now) => ({ ...now, code: typed }));
            if (typed.length === CODE_LENGTH) void go(typed);
          }}
        />
      </>
    ),
    footer: (
      <AboveKeyboard>
        <Button title={step === 'current' ? 'Continue' : 'Change email'} kind={code.length < CODE_LENGTH ? 'secondary' : 'primary'} busy={busy} disabled={code.length < CODE_LENGTH} onPress={() => void go(code)} />
      </AboveKeyboard>
    ),
  };
}

function Steps({ from, to, step }: { from: string; to: string; step: Step }) {
  const palette = usePalette();
  return (
    <View style={[styles.steps, { backgroundColor: palette.surface2 }]}>
      <StepRow number={1} title="Current email" email={from} state={step === 'current' ? 'now' : 'done'} />
      <RowLine inset={58} />
      <StepRow number={2} title="New email" email={to} state={step === 'new' ? 'now' : 'later'} />
    </View>
  );
}

function StepRow({ number, title, email, state }: { number: number; title: string; email: string; state: 'now' | 'done' | 'later' }) {
  const palette = usePalette();
  const back = { now: palette.accent, done: palette.incomeTint, later: palette.lineStrong }[state];
  return (
    <View accessible accessibilityLabel={`${title}, ${email}${state === 'done' ? ', checked' : ''}`} style={styles.step}>
      <View style={[styles.number, { backgroundColor: back }]}>
        {state === 'done' ? <SymbolView name="checkmark" size={12} weight="semibold" tintColor={palette.income} /> : <Text style={[styles.digit, { color: state === 'now' ? palette.accentInk : palette.muted }]}>{number}</Text>}
      </View>
      <View style={styles.words}>
        <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
        <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.email, { color: palette.muted }]}>
          {email}
        </Text>
      </View>
    </View>
  );
}

function Changed({ email }: { email: string }) {
  const palette = usePalette();
  return (
    <Done title="Email changed">
      <Text style={[styles.now, { color: palette.muted }]}>You now sign in with</Text>
      <Text style={[styles.now, styles.strong, { color: palette.ink }]}>{email}</Text>
    </Done>
  );
}

const styles = StyleSheet.create({
  steps: { borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: 16, paddingVertical: 10 },
  number: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  digit: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22 },
  email: { fontSize: 14, lineHeight: 19 },
  now: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  strong: { fontWeight: '600' },
});
