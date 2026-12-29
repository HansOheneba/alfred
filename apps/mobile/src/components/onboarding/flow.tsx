import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/money/screen';
import type { StepProps } from '@/components/onboarding/asked';
import { CurrencyStep } from '@/components/onboarding/currency-step';
import { FrequencyStep } from '@/components/onboarding/frequency-step';
import { NameStep } from '@/components/onboarding/name-step';
import { NotificationsStep } from '@/components/onboarding/notifications-step';
import { StepHeader } from '@/components/onboarding/parts';
import { SpendStep } from '@/components/onboarding/spend-step';
import { TextsStep } from '@/components/onboarding/texts-step';
import { TimesStep } from '@/components/onboarding/times-step';
import { usePageSpace } from '@/components/page';
import { finishOnboarding, keep, saveAnswers, turnOnNotifications, useFirstSpend } from '@/lib/onboarding';
import { moved, placeIn, saidBefore, stepsFor, type Answers, type Offers, type Progress } from '@/lib/onboarding-view';
import { useEdit } from '@/lib/write';

export function OnboardingFlow({ ownerId, start, offers }: { ownerId: string; start: Progress; offers: Offers }) {
  const { row } = usePageSpace();
  const steps = stepsFor(offers);
  const [progress, setProgress] = useState(start);
  const { edit, run } = useEdit();
  const { spend, send, again } = useFirstSpend(ownerId, progress);
  const saving = edit.status === 'saving';
  const index = placeIn(steps, progress.at);
  const step = steps[index];
  const locked = saving || spend.status === 'sending';

  useEffect(() => {
    void keep(ownerId, progress);
  }, [ownerId, progress]);

  const go = (by: 1 | -1, change: Partial<Progress> = {}) => setProgress((now) => ({ ...(moved(now, steps, by) ?? now), ...change }));
  const next = async () => {
    if (!step.saves) return go(1);
    if (await run(() => saveAnswers(progress.answers))) go(1, { saved: true });
  };

  const shared: StepProps = {
    answers: progress.answers,
    said: saidBefore(steps, progress),
    onAnswer: (change: Partial<Answers>) => setProgress((now) => ({ ...now, answers: { ...now.answers, ...change } })),
    onNext: () => void next(),
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={[styles.fill, { paddingTop: row }]}>
        <StepHeader
          count={steps.length}
          index={index}
          onBack={index > 0 && !locked ? () => go(-1) : null}
          trailing={step.id === 'spend' ? { title: 'Not now', onPress: () => finishOnboarding(ownerId), disabled: locked } : undefined}
        />
        <View key={step.id} style={styles.fill}>
          {step.id === 'name' ? <NameStep {...shared} /> : null}
          {step.id === 'currency' ? <CurrencyStep {...shared} own={start.answers.currency} /> : null}
          {step.id === 'times' ? <TimesStep {...shared} /> : null}
          {step.id === 'frequency' ? <FrequencyStep {...shared} saving={saving} problem={edit.status === 'failed' ? edit.text : null} /> : null}
          {step.id === 'notifications' ? <NotificationsStep {...shared} turnOn={() => turnOnNotifications(ownerId)} /> : null}
          {step.id === 'texts' ? <TextsStep {...shared} /> : null}
          {step.id === 'spend' ? <SpendStep currency={progress.answers.currency} spend={spend} onSend={send} onAgain={again} /> : null}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
