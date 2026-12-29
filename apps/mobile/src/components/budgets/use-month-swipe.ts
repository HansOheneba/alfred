import { useMemo } from 'react';
import { PanResponder } from 'react-native';

import { isSideways, swipedBy } from '@/lib/budgets-view';

export function useMonthSwipe({ month, first, last, onChange }: { month: string; first: string; last: string; onChange: (by: -1 | 1) => void }) {
  return useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, { dx, dy }) => isSideways(dx, dy),
        onPanResponderRelease: (_event, { dx, dy }) => {
          const by = swipedBy(dx, dy);
          if (by && (by < 0 ? month > first : month < last)) onChange(by);
        },
      }).panHandlers,
    [month, first, last, onChange],
  );
}
