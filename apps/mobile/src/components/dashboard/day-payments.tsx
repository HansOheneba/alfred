import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { SectionHead } from '@/components/money/parts';
import { PaymentRow } from '@/components/money/payment-row';
import { PaymentSheet, type PaymentOpen } from '@/components/money/payment-sheet';
import { useSheet } from '@/components/money/sheet';
import { activitySubtitle } from '@/lib/activity-view';
import { dayName } from '@/lib/money';
import type { Overview } from '@/lib/overview-view';
import { useActivityPages } from '@/lib/transaction-pages';
import { usePalette } from '@/lib/use-palette';

export function DayPayments({ overview, day, refresh }: { overview: Overview; day: string; refresh: () => void }) {
  const palette = usePalette();
  const payment = useSheet<PaymentOpen>();
  const { listing, more, retry, replace } = useActivityPages(overview.firstPage, { show: 'all', search: '', day }, refresh);
  const rows = listing.status === 'ready' ? listing.page.rows : [];
  return (
    <View>
      <SectionHead title={dayName(day, overview.today)} />
      {listing.status === 'loading' ? <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading" /> : null}
      {listing.status === 'error' ? (
        <>
          <Text accessibilityRole="alert" style={[styles.note, { color: palette.muted }]}>
            {listing.text}
          </Text>
          <Button title="Try again" kind="plain" onPress={retry} />
        </>
      ) : null}
      {listing.status === 'ready' && !rows.length ? <Text style={[styles.note, { color: palette.muted }]}>No payments on this day.</Text> : null}
      {rows.map((row) => (
        <PaymentRow key={row.id} plain row={row} subtitle={activitySubtitle(row)} onPress={() => payment.show({ row, editing: null })} />
      ))}
      {listing.status === 'ready' && listing.page.nextCursor ? <Button title="Load more" kind="plain" busy={listing.more === 'loading'} onPress={more} /> : null}
      <PaymentSheet sheet={payment} overview={overview} onChanged={replace} />
    </View>
  );
}

const styles = StyleSheet.create({
  waiting: { paddingVertical: 40 },
  note: { fontSize: 16, lineHeight: 22, paddingVertical: 8 },
});
