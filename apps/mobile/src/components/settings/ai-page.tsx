import { useRef } from 'react';
import { StyleSheet, Text } from 'react-native';

import { WhatClaudeGets } from '@/components/ai/what-claude-gets';
import { Button } from '@/components/button';
import { Sheet } from '@/components/money/sheet';
import { stopAiPermission } from '@/lib/ai-permission';
import { AI_TEXT } from '@/lib/ai-view';
import { usePalette } from '@/lib/use-palette';

export function AiPage({ open, ownerId, onClose }: { open: boolean; ownerId: string; onClose: () => void }) {
  const palette = usePalette();
  const stopping = useRef(false);
  const text = [styles.text, { color: palette.muted }];
  const stop = () => {
    stopping.current = true;
    onClose();
  };
  /** The page behind goes away once sharing stops, so this one has to be gone first. */
  const dismissed = () => {
    if (!stopping.current) return;
    stopping.current = false;
    void stopAiPermission(ownerId);
  };
  return (
    <Sheet open={open} title="AI and your data" onClose={onClose} onDismissed={dismissed} footer={<Button title="Stop sharing with Claude" kind="remove" onPress={stop} />}>
      <Text style={text}>{AI_TEXT}</Text>
      <WhatClaudeGets />
      <Text style={text}>You agreed to this on this phone. If you stop, automated logging turns off here, and Alfred asks again before you can carry on.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({ text: { fontSize: 16, lineHeight: 22 } });
