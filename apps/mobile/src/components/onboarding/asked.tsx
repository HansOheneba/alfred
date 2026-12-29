import type { ReactNode } from 'react';

import { AlfredSays, Arrive, YouSaid } from '@/components/onboarding/parts';
import type { Answers } from '@/lib/onboarding-view';

export type StepProps = {
  answers: Answers;
  /** Their last answer, as they'd have said it. */
  said: string | null;
  onAnswer: (change: Partial<Answers>) => void;
  onNext: () => void;
};

/** What they said, what Alfred asks next, then what to answer with. `spoken` is the question for VoiceOver. */
export function Asked({ said, spoken, question, children }: { said: string | null; spoken: string; question: ReactNode; children: ReactNode }) {
  const from = said ? 1 : 0;
  return (
    <>
      {said ? (
        <Arrive>
          <YouSaid>{said}</YouSaid>
        </Arrive>
      ) : null}
      <Arrive after={from}>
        <AlfredSays said={spoken}>{question}</AlfredSays>
      </Arrive>
      <Arrive after={from + 1}>{children}</Arrive>
    </>
  );
}
