import { useRef, useState } from 'react';

import { useOverviewChanged } from '@/lib/overview';
import type { Budget } from '@/lib/overview-view';
import { failed, succeeded, write } from '@/lib/write';

type Copy = { copying: boolean; asked: number; missed: Budget[] };

export function useCopyBudgets(month: string) {
  const changed = useOverviewChanged();
  const running = useRef(false);
  const [state, setState] = useState<Copy>({ copying: false, asked: 0, missed: [] });
  const copy = async (from: Budget[]) => {
    if (running.current) return;
    running.current = true;
    setState({ copying: true, asked: from.length, missed: [] });
    const results = await Promise.all(from.map((item) => write('/api/budgets', 'POST', { category: item.category, amount: item.amount, period: month }, '')));
    const missed = from.filter((_, index) => !results[index].ok);
    (missed.length ? failed : succeeded)();
    await changed();
    running.current = false;
    setState({ copying: false, asked: from.length, missed });
  };
  return { ...state, copy };
}
