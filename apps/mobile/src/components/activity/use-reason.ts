import { useEffect, useState } from 'react';

import { isTextReason, reasonTarget } from '@/lib/activity-view';
import { apiFetch } from '@/lib/api';
import type { ActivityRow } from '@/lib/overview-view';
import { isEditable } from '@/lib/payment-edit';
import { write, type WriteResult } from '@/lib/write';

type Reason = { direction: 'in' | 'out'; current: string | null };
/** What the server knows about the text a payment came from. Older servers send only `reason`. */
export type TextStory = {
  reason: Reason | null;
  bankMessageId?: string;
  always?: { payee: string; on: boolean };
  source?: { label: string; text: string };
};

export function useTextStory(row: ActivityRow | null): TextStory | null {
  const target = row && reasonTarget(row);
  const asked = target ? new URLSearchParams(target).toString() : '';
  const category = row?.category;
  const [read, setRead] = useState<{ asked: string; category?: string; story: TextStory } | null>(null);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    void apiFetch(`/api/bank/reason?${asked}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: Partial<TextStory> | null) => {
        if (live && body) setRead({ asked, category, story: { ...body, reason: body.reason ?? null } });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [asked, category]);
  if (read?.asked !== asked) return null;
  return read.category === category ? read.story : { ...read.story, always: undefined };
}

export const saveAlways = (bankMessageId: string, on: boolean) => write('/api/bank/reason/always', 'POST', { bankMessageId, on }, 'Couldn’t save');

export function saveReason(row: ActivityRow, choice: string, fromText: boolean): Promise<WriteResult<object>> {
  const problem = 'Couldn’t save';
  if (!isEditable(row) || (fromText && isTextReason(row.type, choice))) return write('/api/bank/reason', 'POST', { ...reasonTarget(row), choice }, problem);
  return write('/api/transactions', 'PATCH', { transactionId: row.id, changes: { category: choice } }, problem);
}
