import { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';

import { connect } from '@/components/automation/server';
import { useLoggingTrouble } from '@/components/automation/trouble';
import { Button } from '@/components/button';
import { AlfredRow, Bubble, Words } from '@/components/chat/bubble';
import { askForAi } from '@/lib/ai-permission';
import { saidWords, type Fix, type Said } from '@/lib/logging-trouble';
import { usePalette } from '@/lib/use-palette';
import { useEdit } from '@/lib/write';

/** A fix that takes pages of its own. The screen holds them, since this row can scroll away or be replaced while they're open. */
export type FixPage = 'shortcuts' | 'again';

/** Alfred saying that payment texts aren't being logged. Its button works even while nothing can be sent. */
export function LoggingRow({ said, onOpen }: { said: Said; onOpen: (page: FixPage) => void }) {
  const palette = usePalette();
  const trouble = useLoggingTrouble();
  const { edit, run } = useEdit();
  const { text, button } = saidWords(said);

  const before = useRef(text);
  useEffect(() => {
    if (before.current !== text) AccessibilityInfo.announceForAccessibility(text);
    before.current = text;
  }, [text]);

  const fixes: Record<Fix, () => void> = {
    shortcuts: () => onOpen('shortcuts'),
    again: () => onOpen('again'),
    reconnect: () => void run(connect).then((done) => done && trouble.fixed()),
    needs_ai: async () => {
      if (await askForAi()) void run(async () => ((await trouble.letRead()) ? { ok: true, body: {} } : { ok: false, text: 'That didn’t go through. Try again.' }));
    },
  };

  return (
    <AlfredRow>
      <Bubble
        said={text}
        action={
          button ? (
            <>
              {edit.status === 'failed' ? (
                <Text accessibilityRole="alert" style={[styles.failed, { color: palette.danger }]}>
                  {edit.text}
                </Text>
              ) : null}
              <Button compact title={button} busy={edit.status === 'saving'} onPress={fixes[said.failure.fix]} />
            </>
          ) : null
        }>
        <Words text={text} />
      </Bubble>
    </AlfredRow>
  );
}

const styles = StyleSheet.create({
  failed: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
});
