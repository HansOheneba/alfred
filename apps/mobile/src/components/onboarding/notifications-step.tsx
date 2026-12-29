import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button } from '@/components/button';
import { Asked, type StepProps } from '@/components/onboarding/asked';
import { Arrive, Card, Disc, Row, StepPage, Strong } from '@/components/onboarding/parts';
import { usePalette, useTones } from '@/lib/use-palette';

export function NotificationsStep({ said, onNext, turnOn }: StepProps & { turnOn: () => Promise<unknown> }) {
  const palette = usePalette();
  const tones = useTones();
  const [asking, setAsking] = useState(false);
  const ask = () => {
    setAsking(true);
    void turnOn().finally(onNext);
  };
  return (
    <StepPage
      footer={
        <>
          <Button title="Turn on notifications" busy={asking} onPress={ask} />
          <Button title="Not now" kind="secondary" disabled={asking} onPress={onNext} />
        </>
      }>
      <Asked
        said={said}
        spoken="I check in with notifications. Here’s what you’d get:"
        question={
          <>
            I check in with <Strong>notifications</Strong>. Here’s what you’d get:
          </>
        }>
        <Card>
          <Row picture={<Disc icon="sun.max" color={tones.utilities.fg} background={tones.utilities.bg} />} title="Check-ins" detail="At the times you picked" />
          <Row picture={<Disc icon="chart.xyaxis.line" color={tones.rent.fg} background={tones.rent.bg} />} title="Budget alerts" detail="When a budget is nearly used up" />
          <Row picture={<Disc icon="medal" color={tones.invest.fg} background={tones.invest.bg} />} title="Weekly goal and badges" detail="When you reach one" last />
        </Card>
      </Asked>
      <Arrive after={3}>
        <Text style={[styles.later, { color: palette.muted }]}>You can change these any time in Settings.</Text>
      </Arrive>
    </StepPage>
  );
}

const styles = StyleSheet.create({
  later: { fontSize: 14, lineHeight: 19, textAlign: 'center', paddingHorizontal: 16 },
});
