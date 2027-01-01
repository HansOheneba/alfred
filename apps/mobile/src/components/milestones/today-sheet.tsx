import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { PaymentLine } from '@/components/dashboard/payment-line';
import { BottomSheet } from '@/components/money/sheet';
import type { LoggedForYou } from '@/lib/milestones-view';
import { typedMinor } from '@/lib/money';
import { useOverviewChanged } from '@/lib/overview';
import { usePalette } from '@/lib/use-palette';
import { useEdit, write } from '@/lib/write';

const FAILED = 'That didn’t go through. Try again.';

type Props = {
  open: boolean;
  logged: LoggedForYou[];
  onClose: () => void;
  onDismissed: () => void;
  /** Closes everything over the tabs, on the way to another one. */
  onLeave: () => void;
};

export function TodaySheet({ open, logged, onClose, onDismissed, onLeave }: Props) {
  const palette = usePalette();
  const changed = useOverviewChanged();
  const { edit, run, reset } = useEdit();
  const saving = edit.status === 'saving';
  const close = () => {
    reset();
    onClose();
  };
  const go = (to: '/' | '/activity') => {
    reset();
    onLeave();
    router.navigate(to);
  };
  const answer = async (path: string, said: 'looks_right' | 'nothing') => {
    const saved = await run(() => write(path, 'POST', { answer: said }, FAILED));
    if (!saved) return;
    onClose();
    void changed();
  };
  const problem = edit.status === 'failed' ? <Text accessibilityRole="alert" style={[styles.text, { color: palette.danger }]}>{edit.text}</Text> : null;
  return (
    <BottomSheet open={open} title="Today" trailing={null} onClose={close} onDismissed={onDismissed}>
      {logged.length ? (
        <>
          <View>
            <Text style={[styles.label, { color: palette.muted }]}>Logged for you</Text>
            {logged.map((item) => (
              <PaymentLine
                key={item.id}
                payment={{ ...item, minor: typedMinor(item.amount) }}
                title={item.description || item.category}
                subtitle={`${item.category} · ${item.time}`}
              />
            ))}
          </View>
          {problem}
          <View style={styles.actions}>
            <Button title="Looks right" busy={saving} onPress={() => void answer('/api/milestones', 'looks_right')} />
            <Button title="Fix something" kind="secondary" disabled={saving} onPress={() => go('/activity')} />
          </View>
        </>
      ) : (
        <>
          <Text style={[styles.text, { color: palette.muted }]}>Nothing logged yet. Did you spend or earn anything?</Text>
          {problem}
          <View style={styles.actions}>
            <Button title="Tell Alfred" disabled={saving} onPress={() => go('/')} />
            <Button title="Nothing to log" kind="secondary" busy={saving} onPress={() => void answer('/api/checkins', 'nothing')} />
          </View>
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingBottom: 4 },
  text: { fontSize: 16, lineHeight: 22 },
  actions: { gap: 8, paddingTop: 12 },
});
