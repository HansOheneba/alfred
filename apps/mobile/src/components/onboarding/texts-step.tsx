import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AutomationSetup } from '@/components/automation/setup';
import { Button } from '@/components/button';
import type { StepProps } from '@/components/onboarding/asked';
import { Arrive, Disc, StepPage } from '@/components/onboarding/parts';
import { Corners } from '@/constants/theme';
import { balanceTextsLinked } from '@/lib/onboarding';
import { usePalette, useTones } from '@/lib/use-palette';

export function TextsStep({ onNext }: StepProps) {
  const palette = usePalette();
  const tones = useTones();
  const [open, setOpen] = useState(false);
  const closed = () => {
    setOpen(false);
    void balanceTextsLinked().then((linked) => linked && onNext());
  };
  return (
    <StepPage
      footer={
        <>
          <Button title="Set it up" onPress={() => setOpen(true)} />
          <Button title="Not now" kind="secondary" onPress={onNext} />
        </>
      }>
      <Arrive>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          Want Alfred to log your payment texts for you?
        </Text>
      </Arrive>
      <Arrive after={1}>
        <View accessible accessibilityLabel="A text from MTN MoMo becomes a payment: Chop Bar, GHS 45.00" style={styles.example}>
          <View>
            <Text style={[styles.from, { color: palette.muted }]}>MTN MoMo</Text>
            <View style={[styles.text, { backgroundColor: palette.surface2 }]}>
              <Text style={[styles.words, { color: palette.ink }]}>{'Payment made for GHS\u00a045.00 to Chop Bar. Current balance: GHS\u00a0320.00.'}</Text>
            </View>
          </View>
          <View style={styles.arrow}>
            <Disc icon="arrow.down" size={36} color={palette.accent} background={palette.accentSoft} />
          </View>
          <View style={[styles.payment, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <Disc icon="fork.knife" color={tones.groceries.fg} background={tones.groceries.bg} />
            <View style={styles.grow}>
              <Text style={[styles.party, { color: palette.ink }]}>Chop Bar</Text>
              <Text style={[styles.small, { color: palette.muted }]}>Food · 1:14 PM</Text>
            </View>
            <Text style={[styles.words, { color: palette.ink }]}>GHS 45.00</Text>
          </View>
        </View>
      </Arrive>
      <Arrive after={2}>
        <View style={styles.trust}>
          <Disc icon="lock" color={palette.ink} background={palette.surface2} />
          <View style={styles.grow}>
            <Text style={[styles.only, { color: palette.ink }]}>Only payment texts reach Alfred.</Text>
            <Text style={[styles.small, { color: palette.muted }]}>Codes, chats and everything else stay on your phone.</Text>
          </View>
        </View>
      </Arrive>
      <AutomationSetup offered open={open} onClose={closed} />
    </StepPage>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700', paddingTop: 14, paddingHorizontal: 4 },
  example: { gap: 14, paddingTop: 18, paddingBottom: 14 },
  from: { fontSize: 13, lineHeight: 18, fontWeight: '500', paddingLeft: 14, paddingBottom: 6 },
  text: { maxWidth: 290, alignSelf: 'flex-start', borderRadius: Corners.card, borderCurve: 'continuous', borderBottomLeftRadius: Corners.tail, paddingHorizontal: 15, paddingVertical: 11 },
  words: { fontSize: 16, lineHeight: 22 },
  arrow: { alignItems: 'center' },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, borderWidth: 1, borderRadius: Corners.card, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 10 },
  grow: { flex: 1 },
  party: { fontSize: 17, lineHeight: 22 },
  small: { fontSize: 14, lineHeight: 19 },
  trust: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  only: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
});
