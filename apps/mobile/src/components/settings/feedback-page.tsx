import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { Sheet } from '@/components/money/sheet';
import { AboveKeyboard } from '@/components/settings/above-keyboard';
import { Done } from '@/components/settings/done';
import { pickShots, sendFeedback } from '@/components/settings/shots';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { FEEDBACK_KINDS, MAX_FEEDBACK_CHARS, MAX_SHOTS, type FeedbackKind } from '@/lib/account-view';
import { usePalette } from '@/lib/use-palette';
import { useEdit } from '@/lib/write';

export function FeedbackPage({ open, onClose }: { open: boolean; onClose: () => void }) {
  const palette = usePalette();
  const { edit, run, reset } = useEdit();
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [body, setBody] = useState('');
  const [shots, setShots] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [sent, setSent] = useState(false);
  const busy = edit.status === 'saving';

  const add = async () => {
    setAdding(true);
    const picked = await pickShots(MAX_SHOTS - shots.length);
    setAdding(false);
    setUnreadable(picked.unreadable);
    setShots((current) => [...current, ...picked.uris].slice(0, MAX_SHOTS));
  };
  const send = async () => {
    if (await run(() => sendFeedback(kind, body, shots))) setSent(true);
  };
  /** What they typed waits here until it's sent, even if the page closes. */
  const dismissed = () => {
    reset();
    setUnreadable(false);
    if (!sent) return;
    setKind(null);
    setBody('');
    setShots([]);
    setSent(false);
  };

  const label = [styles.label, { color: palette.muted }];
  return (
    <Sheet
      open={open}
      title="Help and feedback"
      onClose={onClose}
      onDismissed={dismissed}
      footer={
        <AboveKeyboard>
          {sent ? <Button title="Done" onPress={onClose} /> : <Button title={edit.status === 'failed' ? 'Try again' : 'Send'} kind={body.trim() ? 'primary' : 'secondary'} busy={busy} disabled={adding || !body.trim()} onPress={() => void send()} />}
        </AboveKeyboard>
      }>
      {sent ? (
        <Done title="Sent. Thank you." />
      ) : (
        <View style={styles.form}>
          <View style={styles.block}>
            <Text style={label}>What’s it about</Text>
            <View style={styles.kinds}>
              {FEEDBACK_KINDS.map((item) => {
                const on = item.value === kind;
                return (
                  <Pressable
                    key={item.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    hitSlop={{ top: 2, bottom: 2 }}
                    onPress={() => setKind(on ? null : item.value)}
                    style={({ pressed }) => [styles.kind, { backgroundColor: on ? palette.accent : palette.surface2, opacity: pressed ? 0.7 : 1 }]}>
                    <Text style={[styles.kindText, { color: on ? palette.accentInk : palette.ink }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <TextInput
            multiline
            value={body}
            onChangeText={setBody}
            maxLength={MAX_FEEDBACK_CHARS}
            placeholder="Tell us what you saw"
            placeholderTextColor={palette.muted}
            selectionColor={palette.accent}
            accessibilityLabel="What happened"
            style={[styles.text, { color: palette.ink, backgroundColor: palette.surface2 }]}
          />
          <View style={styles.block}>
            <View style={styles.head}>
              <Text style={label}>Screenshots</Text>
              <Text style={[styles.limit, { color: palette.muted }]}>Up to {MAX_SHOTS}</Text>
            </View>
            <View style={styles.shots}>
              {shots.map((uri, index) => (
                <View key={uri}>
                  <Image source={{ uri }} accessibilityLabel={`Screenshot ${index + 1}`} style={[styles.shot, { borderColor: palette.lineStrong }]} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove screenshot ${index + 1}`}
                    hitSlop={10}
                    onPress={() => setShots((current) => current.filter((item) => item !== uri))}
                    style={[styles.remove, { backgroundColor: palette.ink }]}>
                    <SymbolView name="xmark" size={10} weight="bold" tintColor={palette.sheet} />
                  </Pressable>
                </View>
              ))}
              {shots.length < MAX_SHOTS ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add a screenshot"
                  accessibilityState={{ busy: adding }}
                  disabled={adding || busy}
                  onPress={() => void add()}
                  style={({ pressed }) => [styles.shot, styles.add, { borderColor: palette.lineStrong, opacity: pressed ? 0.6 : 1 }]}>
                  {adding ? <ActivityIndicator color={palette.accent} /> : <SymbolView name="plus" size={17} weight="medium" tintColor={palette.accent} />}
                  <Text style={[styles.kindText, { color: palette.accent }]}>Add</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          {edit.status === 'failed' ? <Problem text={edit.text} /> : unreadable ? <Problem text="That picture couldn’t be added. Try another." /> : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: 20, paddingTop: 6 },
  block: { gap: 8 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingHorizontal: 4 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind: { minHeight: 40, borderRadius: Corners.pill, paddingHorizontal: 14, justifyContent: 'center' },
  kindText: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  text: { height: 148, borderRadius: Corners.card, borderCurve: 'continuous', padding: 14, paddingTop: 14, fontSize: 17, lineHeight: 22, textAlignVertical: 'top' },
  head: { flexDirection: 'row', justifyContent: 'space-between' },
  limit: { fontSize: 14, lineHeight: 19, paddingRight: 4 },
  shots: { flexDirection: 'row', gap: 10 },
  shot: { width: 92, height: 150, borderRadius: Corners.inner, borderCurve: 'continuous', borderWidth: 1 },
  add: { borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 8 },
  remove: { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
