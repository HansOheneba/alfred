import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { Alfred } from '@/components/art/alfred';
import { Button } from '@/components/button';
import { Composer, useDraft } from '@/components/chat/composer';
import { Thinking } from '@/components/chat/thinking';
import { AlfredSays, Arrive, StepScroll, Strong, useFoot, YouSaid } from '@/components/onboarding/parts';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import type { FirstSpend } from '@/lib/onboarding';
import { firstSpend } from '@/lib/onboarding-view';
import { usePalette } from '@/lib/use-palette';

type Props = { currency: string; spend: FirstSpend; onSend: (said: { text: string } | { photo: string }, sent?: () => void) => void; onAgain: () => void };

export function SpendStep({ currency, spend, onSend, onAgain }: Props) {
  const palette = usePalette();
  const { keyboardUp, foot } = useFoot();
  const draft = useDraft();
  const example = firstSpend(currency);
  const sending = spend.status === 'sending';
  return (
    <View style={[styles.page, { paddingBottom: foot }]}>
      <StepScroll>
        <View style={styles.art}>{keyboardUp ? null : <Alfred size={150} />}</View>
        <Arrive>
          <AlfredSays said="Log your first spend. What was it, and how much?">
            <Strong>Log your first spend.</Strong> What was it, and how much?
          </AlfredSays>
        </Arrive>
        {spend.status === 'waiting' ? (
          <Arrive after={1}>
            <View style={styles.example}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Send: ${example}`}
                onPress={() => onSend({ text: example })}
                style={({ pressed }) => [styles.bubble, { backgroundColor: palette.accentSoft, opacity: pressed ? 0.6 : 1 }]}>
                <Text style={[styles.words, { color: palette.accent }]}>{example}</Text>
                <SymbolView name="paperplane" size={16} tintColor={palette.accent} />
              </Pressable>
              <Text style={[styles.hint, { color: palette.muted }]}>Tap to try it</Text>
            </View>
          </Arrive>
        ) : (
          <YouSaid>{spend.said}</YouSaid>
        )}
        {spend.status === 'sending' ? <Thinking step={spend.step} /> : null}
        {spend.status === 'failed' ? (
          <View style={styles.failed}>
            <Text accessibilityRole="alert" style={[styles.problem, { color: palette.danger }]}>
              {spend.problem}
            </Text>
            <Button compact kind="plain" title="Try again" onPress={onAgain} />
          </View>
        ) : null}
      </StepScroll>
      <Composer
        draft={draft}
        locked={sending}
        onSend={(text, sent) => {
          Keyboard.dismiss();
          onSend({ text }, sent);
        }}
        onPhoto={(photo) => onSend({ photo })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  art: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  example: { alignItems: 'flex-end', gap: 6 },
  bubble: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: Corners.card, borderCurve: 'continuous', borderBottomRightRadius: Corners.tail, paddingHorizontal: 15, paddingVertical: 11 },
  words: { flexShrink: 1, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  hint: { fontSize: 13, lineHeight: 18, paddingRight: 4 },
  failed: { alignItems: 'center' },
  problem: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
