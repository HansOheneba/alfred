import { useState } from 'react';

import { FullPage, Stage, StageTitle } from '@/components/automation/stage';
import { StepCards } from '@/components/automation/step-cards';
import { useLoggingTrouble } from '@/components/automation/trouble';
import { Walkthrough } from '@/components/automation/walkthrough';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { hasPictures, openShortcuts } from '@/lib/automation';
import { FIX_TAPS, fixCards, YOUR_SHORTCUT } from '@/lib/automation-view';

const STUCK = 'Shortcuts didn’t open. Open it from your Home Screen.';

/** For a shortcut that runs without its text. Opened from Settings and from chat. */
export function ShortcutsFix({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <FullPage open={open} onClose={onClose}>
      {hasPictures ? <FixInPictures onClose={onClose} /> : <FixInWords onClose={onClose} />}
    </FullPage>
  );
}

/** Finishing in either place counts, so Alfred stops asking. */
function useFinish(onClose: () => void) {
  const trouble = useLoggingTrouble();
  const [failure] = useState(() => trouble.getState().said?.failure);
  return () => {
    if (failure) trouble.tried(failure);
    onClose();
  };
}

function FixInPictures({ onClose }: { onClose: () => void }) {
  const [stuck, setStuck] = useState(false);
  const finish = useFinish(onClose);
  async function open(first: boolean) {
    const opened = await openShortcuts(first ? YOUR_SHORTCUT : undefined);
    setStuck(!opened);
    return opened;
  }
  return <Walkthrough taps={FIX_TAPS} problem={stuck ? <Problem text={STUCK} /> : null} onOpen={open} onMatches={finish} onBack={onClose} onClose={onClose} />;
}

function FixInWords({ onClose }: { onClose: () => void }) {
  const finish = useFinish(onClose);
  return (
    <Stage onClose={onClose} footer={<OpenShortcuts onDone={finish} />}>
      <FixSteps />
    </Stage>
  );
}

export function FixSteps() {
  return (
    <>
      <StageTitle title="Fix it in Shortcuts" text="The automation ran, but sent no text." />
      <StepCards cards={fixCards} />
    </>
  );
}

/** `onDone` can be pressed once they've been to Shortcuts, or been told to go there themselves. */
export function OpenShortcuts({ onDone }: { onDone?: () => void }) {
  const [opened, setOpened] = useState<boolean | null>(null);
  const done = opened === null ? undefined : onDone;
  return (
    <>
      {opened === false ? <Problem text={STUCK} /> : null}
      {done ? <Button title="Done" onPress={done} /> : null}
      <Button title="Open Shortcuts" kind={done ? 'plain' : 'primary'} onPress={() => void openShortcuts().then(setOpened)} />
    </>
  );
}
