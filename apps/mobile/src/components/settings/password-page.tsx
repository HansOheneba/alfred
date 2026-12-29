import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { AboveKeyboard } from '@/components/settings/above-keyboard';
import { CodeStep } from '@/components/settings/code-step';
import { SecretField } from '@/components/settings/fields';
import type { SheetPage } from '@/components/settings/sheet-page';
import { passwordNotes, passwordReady } from '@/lib/account-view';
import { CODE_LENGTH, SHORTEST_PASSWORD } from '@/lib/auth-view';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/use-palette';
import { useEdit, write } from '@/lib/write';

const START = { password: '', again: '', tried: false, code: '', round: 0 };
const LENGTH = {
  none: null,
  good: { text: `At least ${SHORTEST_PASSWORD} characters`, tone: 'good' },
  short: { text: `Use at least ${SHORTEST_PASSWORD} characters`, tone: 'bad' },
  long: { text: 'Use at most 72 characters', tone: 'bad' },
} as const;

/** `round` counts the codes emailed. Above 0, the server wants one before it saves. */
export function usePasswordPage({ adding, email, onBack, onSaved }: { adding: boolean; email: string; onBack: () => void; onSaved: () => void }): SheetPage & { restart: () => void } {
  const palette = usePalette();
  const { edit, run, reset } = useEdit();
  const [form, setForm] = useState(START);
  const { password, again, tried, code, round } = form;
  const busy = edit.status === 'saving';
  const problem = edit.status === 'failed' ? edit.text : null;
  const restart = () => {
    reset();
    setForm(START);
  };
  const type = (typed: Partial<typeof START>) => {
    reset();
    setForm((now) => ({ ...now, ...typed }));
  };

  const save = async (withCode?: string) => {
    if (busy) return;
    if (!passwordReady(password, again)) return setForm((now) => ({ ...now, tried: true }));
    const saved = await run(() => write<{ step?: 'saved' | 'code' }>('/api/account/password', 'POST', withCode ? { password, code: withCode } : { password }, 'Couldn’t save'));
    if (!saved) return;
    if (saved.step === 'code') return setForm((now) => ({ ...now, code: '', round: now.round + 1 }));
    await supabase.auth.refreshSession().catch(() => undefined);
    onSaved();
  };

  const title = adding ? 'Add a password' : 'Change password';
  if (round) {
    return {
      title,
      restart,
      leading: { title: 'Back', disabled: busy, onPress: () => type({ round: 0, code: '' }) },
      content: (
        <>
          <Text style={[styles.why, { color: palette.muted }]}>It’s been a while since you signed in, so we need to check it’s you.</Text>
          <CodeStep
            label={`Code from ${email}`}
            round={round}
            code={code}
            problem={problem}
            busy={busy}
            onResend={() => void save()}
            onChange={(typed) => {
              type({ code: typed });
              if (typed.length === CODE_LENGTH) void save(typed);
            }}
          />
        </>
      ),
      footer: (
        <AboveKeyboard>
          <Button title="Save password" kind={code.length < CODE_LENGTH ? 'secondary' : 'primary'} busy={busy} disabled={code.length < CODE_LENGTH} onPress={() => void save(code)} />
        </AboveKeyboard>
      ),
    };
  }
  const notes = passwordNotes(password, again, tried);
  return {
    title,
    restart,
    leading: { title: 'Back', disabled: busy, onPress: onBack },
    content: (
      <>
        <SecretField label="New password" value={password} onChangeText={(typed) => type({ password: typed })} autoFocus returnKeyType="next" note={LENGTH[notes.length]} />
        <SecretField
          label="Type it again"
          value={again}
          onChangeText={(typed) => type({ again: typed })}
          onSubmitEditing={() => void save()}
          returnKeyType="go"
          submitBehavior="submit"
          note={notes.again === 'different' ? { text: 'Those don’t match', tone: 'bad' } : null}
        />
        {problem ? <Problem text={problem} /> : null}
      </>
    ),
    footer: (
      <AboveKeyboard>
        <Button title="Save password" kind={password && again ? 'primary' : 'secondary'} busy={busy} disabled={!password || !again} onPress={() => void save()} />
      </AboveKeyboard>
    ),
  };
}

const styles = StyleSheet.create({ why: { fontSize: 16, lineHeight: 22, paddingHorizontal: 4 } });
