import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FrostBanner } from '@/components/frost-banner';
import { Problem } from '@/components/money/form';
import { offerAmount, offerTitle } from '@/lib/budget-edit';
import { useOverviewChanged } from '@/lib/overview';
import { failed, succeeded, write } from '@/lib/write';

type State = { status: 'shown' } | { status: 'setting' } | { status: 'failed'; text: string } | { status: 'hidden' };

export function Suggestion({ category, offerMinor, currency, month, onChange }: { category: string; offerMinor: number; currency: string; month: string; onChange: () => void }) {
  const changed = useOverviewChanged();
  const [state, setState] = useState<State>({ status: 'shown' });
  if (state.status === 'hidden') return null;

  const set = async () => {
    setState({ status: 'setting' });
    const result = await write('/api/budgets', 'POST', { category, amount: offerAmount(offerMinor), period: month }, 'That budget couldn’t be set. Try again.');
    if (!result.ok) {
      failed();
      return setState({ status: 'failed', text: result.text });
    }
    succeeded();
    await changed();
    setState({ status: 'shown' });
  };
  const notNow = async () => {
    setState({ status: 'hidden' });
    const result = await write('/api/budgets/tracked', 'PATCH', { category }, 'That couldn’t be saved.');
    if (result.ok) return void changed();
    failed();
    setState({ status: 'failed', text: result.text });
  };

  return (
    <View style={styles.suggestion}>
      <FrostBanner
        art="jar"
        title={offerTitle(category, offerMinor, currency)}
        action="Set budget"
        busy={state.status === 'setting'}
        onAction={() => void set()}
        onClose={() => void notNow()}
        onPress={onChange}
        pressLabel="Change the amount"
      />
      {state.status === 'failed' ? <Problem text={state.text} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  suggestion: { gap: 10 },
});
