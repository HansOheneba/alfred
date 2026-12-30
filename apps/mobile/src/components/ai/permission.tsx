import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { WhatClaudeGets } from '@/components/ai/what-claude-gets';
import { AuthPage } from '@/components/auth/page';
import { TextLink } from '@/components/auth/parts';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { BottomSheet } from '@/components/money/sheet';
import { leave } from '@/components/settings/leaving';
import { LEAVING } from '@/lib/account-view';
import { giveAiPermission } from '@/lib/ai-permission';
import { AI_TEXT, AI_TITLE } from '@/lib/ai-view';
import { usePalette } from '@/lib/use-palette';
import { openWebPage } from '@/lib/web-pages';
import { useEdit } from '@/lib/write';

/** Asked before anything opens, because nearly everything Alfred does goes through Claude. */
export function AiPermissionPage({ ownerId }: { ownerId: string }) {
  const palette = usePalette();
  const [declining, setDeclining] = useState(false);
  const [closing, setClosing] = useState(false);
  const { edit, run, reset } = useEdit();
  const busy = edit.status === 'saving';
  const text = [styles.text, { color: palette.muted }];

  const cancel = () => {
    if (busy) return;
    reset();
    setDeclining(false);
    setClosing(false);
  };

  return (
    <AuthPage
      title={AI_TITLE}
      text={AI_TEXT}
      bottom={
        <View style={styles.choices}>
          <Button title="Agree and continue" onPress={() => giveAiPermission(ownerId)} />
          <Button title="Not now" kind="secondary" onPress={() => setDeclining(true)} />
        </View>
      }>
      <WhatClaudeGets />
      <View>
        <Text style={text}>You can stop sharing at any time in Settings.</Text>
        <TextLink title="Read the Privacy page" side="flex-start" disabled={false} onPress={() => openWebPage('privacy')} />
      </View>
      <BottomSheet open={declining} title={closing ? LEAVING['close-account'].title : 'Alfred needs Claude to work'} trailing={null} onClose={cancel}>
        <Text style={text}>{closing ? LEAVING['close-account'].text : 'Without it, Alfred can’t read your messages or reply. Nothing you’ve logged is lost if you sign out.'}</Text>
        {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
        <View style={[styles.choices, styles.under]}>
          {closing ? (
            <Button title={LEAVING['close-account'].confirm} kind="danger" busy={busy} onPress={() => void run(() => leave('close-account'))} />
          ) : (
            <>
              <Button title="Sign out" busy={busy} onPress={() => void run(() => leave('sign-out'))} />
              <Button title="Close my account" kind="remove" disabled={busy} onPress={() => setClosing(true)} />
            </>
          )}
          <Button title="Go back" kind="secondary" disabled={busy} onPress={cancel} />
        </View>
      </BottomSheet>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 16, lineHeight: 22 },
  choices: { gap: 10 },
  under: { paddingTop: 12 },
});
