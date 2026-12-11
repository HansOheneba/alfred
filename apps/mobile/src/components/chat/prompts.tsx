import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AlfredRow, Bubble, Words } from '@/components/chat/bubble';
import { Chip } from '@/components/chat/chips';
import { apiFetch } from '@/lib/api';
import type { Chat } from '@/lib/chat-store';
import { CATCH_UP, startersFor, type Prompt, type Suggestion } from '@/lib/follow-ups';
import { usePalette } from '@/lib/use-palette';

/** What sits above the message box: ways to start, an answer Alfred is waiting for, or things to ask next. */
export function PromptRow({ prompt, chat, onPick }: { prompt: Prompt; chat: Chat; onPick: (suggestion: Suggestion) => void }) {
  const suggest = (suggestion: Suggestion) => ({ label: suggestion.label, onPress: () => onPick(suggestion) });
  if (prompt.kind === 'welcome') return <Welcome onPick={onPick} />;
  if (prompt.kind === 'checkin') {
    return <ChipRow label="Keep today's check-ins?" chips={[{ label: 'Yes', onPress: () => chat.answerCheckin('keep') }, { label: 'No, skip today', onPress: () => chat.answerCheckin('skip') }]} />;
  }
  if (prompt.kind === 'freshStart') return <ChipRow label="Start fresh tomorrow?" chips={[{ label: 'Yes, start Monday', onPress: () => chat.answerCheckin('fresh') }, suggest(CATCH_UP)]} />;
  return <ChipRow label="Suggested follow-up questions" chips={prompt.suggestions.map(suggest)} />;
}

/** Chips in one line that scrolls sideways. One that saves something says so when it can't. */
function ChipRow({ label, chips }: { label: string; chips: { label: string; onPress: () => void | Promise<boolean> }[] }) {
  const palette = usePalette();
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open');
  const press = (onPress: () => void | Promise<boolean>) => async () => {
    const saving = onPress();
    if (!saving) return;
    setState('busy');
    setState((await saving) ? 'open' : 'failed');
  };
  return (
    <View>
      <ScrollView horizontal accessibilityLabel={label} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.line}>
        {chips.map((chip) => (
          <Chip key={chip.label} label={chip.label} disabled={state === 'busy'} onPress={press(chip.onPress)} />
        ))}
      </ScrollView>
      {state === 'failed' ? (
        <Text accessibilityRole="alert" style={[styles.failed, { color: palette.muted }]}>
          That couldn’t be saved. Try again.
        </Text>
      ) : null}
    </View>
  );
}

type Person = { name: string; currency?: string };

async function readPerson(): Promise<Person> {
  const response = await apiFetch('/api/settings').catch(() => null);
  const body = (await response?.json().catch(() => null)) as { ok?: boolean; settings?: Person } | null;
  return (body?.ok && body.settings) || { name: '' };
}

/** A first conversation: Alfred says hello by name, with an example in their own currency. */
function Welcome({ onPick }: { onPick: (suggestion: Suggestion) => void }) {
  const [person, setPerson] = useState<Person | null>(null);
  useEffect(() => {
    let live = true;
    void readPerson().then((read) => live && setPerson(read));
    return () => {
      live = false;
    };
  }, []);
  if (!person) return null;
  const name = person.name.trim();
  const hello = `${name ? `Hi ${name}, I’m Alfred.` : 'Hi, I’m Alfred.'} Tell me what you spend, in your own words.`;
  return (
    <View style={styles.welcome}>
      <AlfredRow>
        <Bubble said={hello}>
          <Words text={hello} />
        </Bubble>
      </AlfredRow>
      <View accessibilityLabel="Ways to start" style={styles.starters}>
        {startersFor(person.currency).map((suggestion) => (
          <Chip key={suggestion.label} label={suggestion.label} onPress={() => onPick(suggestion)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  failed: { paddingHorizontal: 16, paddingBottom: 8, fontSize: 13, fontWeight: '600' },
  welcome: { gap: 16, paddingHorizontal: 16, paddingBottom: 12 },
  starters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
