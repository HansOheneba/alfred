import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { Button } from '@/components/button';
import type { StepProps } from '@/components/onboarding/asked';
import { AlfredSays, Arrive, StepPage, Strong } from '@/components/onboarding/parts';
import { Corners } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

/** The server's limit. */
const LONGEST = 80;

export function NameStep({ answers, onAnswer, onNext }: StepProps) {
  const palette = usePalette();
  const [name, setName] = useState(answers.name);
  const [typing, setTyping] = useState(false);
  const given = name.trim();
  const next = () => {
    if (!given) return;
    onAnswer({ name: given });
    onNext();
  };
  return (
    <StepPage
      footer={
        <>
          <TextInput
            style={[styles.input, { color: palette.ink, backgroundColor: palette.surface2, borderColor: typing ? palette.accent : palette.surface2 }]}
            value={name}
            onChangeText={setName}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            onSubmitEditing={next}
            submitBehavior="submit"
            autoFocus
            autoCapitalize="words"
            autoComplete="given-name"
            textContentType="givenName"
            autoCorrect={false}
            maxLength={LONGEST}
            returnKeyType="next"
            enablesReturnKeyAutomatically
            placeholder="Your name"
            placeholderTextColor={palette.faint}
            selectionColor={palette.accent}
            accessibilityLabel="Your name"
          />
          <Button title="Continue" onPress={next} disabled={!given} />
        </>
      }>
      <Arrive>
        <AlfredSays face={false} said="Hi, I’m Alfred. A few quick questions and you’re set.">
          Hi, I’m Alfred. A few quick questions and you’re set.
        </AlfredSays>
      </Arrive>
      <Arrive after={2}>
        <AlfredSays said="First, what should I call you?">
          First, what should I <Strong>call you</Strong>?
        </AlfredSays>
      </Arrive>
    </StepPage>
  );
}

const styles = StyleSheet.create({
  input: { height: 52, borderWidth: 2, borderRadius: Corners.pill, paddingHorizontal: 14, fontSize: 17 },
});
