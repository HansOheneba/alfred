import { useState } from 'react';

import { AiChoices, AiNote, AiSheet, AskChoices } from '@/components/ai/permission-sheet';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { giveAiPermission, stopAiPermission, useAiState } from '@/lib/ai-permission';
import { useEdit } from '@/lib/write';

export function AiPage({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <AiSheet open={open} onClose={onClose}>
      <Choices onClose={onClose} />
    </AiSheet>
  );
}

function Choices({ onClose }: { onClose: () => void }) {
  const { permission } = useAiState();
  // As it was when this opened, so it doesn't change while it closes.
  const [given] = useState(permission === 'given');
  const { edit, run } = useEdit();
  const agree = () => {
    void giveAiPermission();
    onClose();
  };
  const stop = async () => {
    const stopped = await run(async () => ((await stopAiPermission()) ? { ok: true, body: {} } : { ok: false, text: 'That didn’t save, so Alfred is still sharing. Try again.' }));
    if (stopped) onClose();
  };
  if (!given) return <AskChoices onAgree={agree} onClose={onClose} />;
  return (
    <>
      {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
      <AiChoices>
        <Button title="Keep sharing" onPress={onClose} />
        <Button title="Stop sharing" kind="remove" busy={edit.status === 'saving'} onPress={() => void stop()} />
      </AiChoices>
      <AiNote text="If you stop, Alfred can’t reply." />
    </>
  );
}
