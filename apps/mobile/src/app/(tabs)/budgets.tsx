import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { GhostBudgets } from '@/components/art/ghosts';
import { BudgetSheet, type BudgetOpen } from '@/components/budgets/budget-sheet';
import { newForm, offerForm } from '@/components/budgets/limit-form';
import { Suggestion } from '@/components/budgets/suggestion';
import { useCopyBudgets } from '@/components/budgets/use-copy-budgets';
import { useMonthSwipe } from '@/components/budgets/use-month-swipe';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { BudgetList } from '@/components/money/budget-rows';
import { Problem } from '@/components/money/form';
import { SectionHead } from '@/components/money/parts';
import { PeriodSwitcher } from '@/components/money/period-switcher';
import { MoneyScroll } from '@/components/money/screen';
import { useSheet, type SheetHandle } from '@/components/money/sheet';
import { usePageSpace } from '@/components/page';
import { RoundButton } from '@/components/round-button';
import { daysText, inOrder, leftToCopy, noBudgets, notCopied, splitTracked } from '@/lib/budgets-view';
import { monthPeriod } from '@/lib/calendar-view';
import { useOverview } from '@/lib/overview';
import { firstBudgetMonth, monthBudgets, shiftMonth, watching, type Overview } from '@/lib/overview-view';

const ASK_ALFRED = 'I want to set a budget';

export default function BudgetsScreen() {
  const { load, refresh } = useOverview();
  const [picked, setMonth] = useState<string | null>(null);
  const sheet = useSheet<BudgetOpen>();
  const monthOf = (overview: Overview) => picked ?? overview.today.slice(0, 7);
  return (
    <MoneyScroll
      title="Budgets"
      load={load}
      refresh={refresh}
      right={(overview) => (
        <View style={styles.controls}>
          <PeriodSwitcher period={monthPeriod(monthOf(overview))} first={firstBudgetMonth(overview)} today={overview.today} onChange={({ month }) => setMonth(month)} />
          <RoundButton icon="plus" label="Add a budget" onPress={() => sheet.show({ budget: null, form: newForm() })} />
        </View>
      )}>
      {(overview) => <Month key={monthOf(overview)} overview={overview} month={monthOf(overview)} onMonth={setMonth} sheet={sheet} />}
    </MoneyScroll>
  );
}

function Month({ overview, month, onMonth, sheet }: { overview: Overview; month: string; onMonth: (month: string) => void; sheet: SheetHandle<BudgetOpen> }) {
  const { currency, today } = overview;
  const thisMonth = today.slice(0, 7);
  const { height } = useWindowDimensions();
  const space = usePageSpace();
  const swipe = useMonthSwipe({ month, first: firstBudgetMonth(overview), last: thisMonth, onChange: useCallback((by) => onMonth(shiftMonth(month, by)), [month, onMonth]) });
  const copied = useCopyBudgets(month);

  const budgets = inOrder(monthBudgets(overview, month), month < thisMonth);
  const { offer, rest } = splitTracked(watching(overview, month));
  const before = monthBudgets(overview, shiftMonth(month, -1));
  const empty = budgets.length ? null : noBudgets({ month, today, before, ever: overview.budgets.length > 0 });
  const missed = leftToCopy(copied.missed, budgets);
  const problem = missed.length && !copied.copying ? <Problem text={notCopied(missed.map((item) => item.category), copied.asked)} /> : null;
  const add = () => sheet.show({ budget: null, form: newForm() });

  return (
    <>
      <View {...swipe} style={[styles.month, { minHeight: height - space.top - space.bottom }]}>
        {budgets.length || rest.length ? (
          <View>
            {budgets.length ? <SectionHead title="Your budgets" note={daysText(month, today)} /> : null}
            <BudgetList budgets={budgets} tracked={rest} currency={currency} onOpen={(budget) => sheet.show({ budget, form: null })} />
          </View>
        ) : null}
        {budgets.length && problem ? (
          <View>
            {problem}
            <Button title="Try again" kind="plain" onPress={() => void copied.copy(missed)} />
          </View>
        ) : null}
        {offer ? (
          <Suggestion
            key={`${offer.category}-${offer.offerMinor}`}
            category={offer.category}
            offerMinor={offer.offerMinor}
            currency={currency}
            month={thisMonth}
            onChange={() => sheet.show({ budget: null, form: offerForm(offer.category, offer.offerMinor) })}
          />
        ) : null}
        {empty ? (
          <EmptyState art={<GhostBudgets />} title={empty.title} text={empty.text}>
            {empty.copyFrom ? (
              <>
                <Button title={`Use ${empty.copyFrom}’s budgets`} busy={copied.copying} onPress={() => void copied.copy(before)} />
                {problem}
                <Button title="Add a budget" kind="secondary" disabled={copied.copying} onPress={add} />
              </>
            ) : empty.text ? (
              <>
                <Button title="Set one with Alfred" onPress={() => router.navigate({ pathname: '/', params: { question: ASK_ALFRED } })} />
                <Button title="Add it myself" kind="secondary" onPress={add} />
              </>
            ) : null}
          </EmptyState>
        ) : null}
      </View>
      <BudgetSheet sheet={sheet} overview={overview} month={month} taken={budgets.map((budget) => budget.category)} />
    </>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', gap: 8 },
  month: { gap: 18 },
});
