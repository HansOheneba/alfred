import { useIsFocused } from 'expo-router';

import { MilestonesPage } from '@/components/milestones/milestones-page';
import { NewBadge } from '@/components/milestones/new-badge';
import { StreakCard } from '@/components/milestones/streak-card';
import { TodaySheet } from '@/components/milestones/today-sheet';
import { useSheet } from '@/components/money/sheet';
import { useNewBadge } from '@/lib/milestones';
import type { MilestonesHome } from '@/lib/milestones-view';

/** The streak card and everything it opens. `card` is off while someone is still setting up; a new badge still shows. */
export function HomeMilestones({ home: { progress, loggedForYou }, card, covered }: { home: MilestonesHome; card: boolean; covered: boolean }) {
  const page = useSheet<true>();
  const today = useSheet<'home' | 'page'>();
  const free = useIsFocused() && !covered && !today.item && (!page.item || page.open);
  const badge = useNewBadge(progress.badges, free);

  const sheets = (from: 'home' | 'page') => (
    <>
      <TodaySheet open={today.open && today.item === from} logged={loggedForYou} onClose={today.close} onDismissed={today.dismissed} onLeave={() => { today.close(); page.close(); }} />
      {(page.item ? 'page' : 'home') === from ? <NewBadge badge={badge.badge} open={badge.open} onClose={badge.close} onDismissed={badge.dismissed} /> : null}
    </>
  );
  return (
    <>
      {card ? <StreakCard progress={progress} onOpen={() => page.show(true)} onToday={() => today.show('home')} /> : null}
      <MilestonesPage
        open={page.open}
        progress={progress}
        onToday={() => today.show('page')}
        onClose={page.close}
        onDismissed={() => {
          today.dismissed();
          page.dismissed();
        }}>
        {sheets('page')}
      </MilestonesPage>
      {sheets('home')}
    </>
  );
}
