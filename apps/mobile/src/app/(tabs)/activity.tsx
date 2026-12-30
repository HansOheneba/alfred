import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, RefreshControl, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { FilterChips } from '@/components/activity/filter-chips';
import { FilterSheet } from '@/components/activity/filter-sheet';
import { ReasonSheet } from '@/components/activity/reason-sheet';
import { GhostPayments } from '@/components/art/ghosts';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { Glass } from '@/components/glass';
import { PaymentRow } from '@/components/money/payment-row';
import { PaymentSheet, type PaymentOpen } from '@/components/money/payment-sheet';
import { MoneyScroll, Screen } from '@/components/money/screen';
import { useSheet } from '@/components/money/sheet';
import { PageHeader, usePageSpace } from '@/components/page';
import { RoundButton } from '@/components/round-button';
import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import { activityQuery, activitySubtitle, filterChips, needsCategory, NO_FILTERS, nothingText, shownDays, withCategory } from '@/lib/activity-view';
import { useCustomCategories } from '@/lib/custom-categories';
import { useLive } from '@/lib/live';
import { useOverview, useOverviewChanged } from '@/lib/overview';
import { isPlainQuery, type LedgerRow, type Overview } from '@/lib/overview-view';
import { useActivityPages } from '@/lib/transaction-pages';
import { usePalette } from '@/lib/use-palette';

const SEARCH_WAIT_MS = 250;

export default function ActivityScreen() {
  const { load, refresh } = useOverview();
  if (load.status !== 'ready') {
    return (
      <MoneyScroll title="Activity" load={load} refresh={refresh}>
        {() => null}
      </MoneyScroll>
    );
  }
  return <Payments overview={load.overview} refreshing={load.refreshing} refresh={refresh} />;
}

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** A payment that logs itself shows up while the page is open, and on coming back to the app. */
function useFreshWhileOpen() {
  const changed = useOverviewChanged();
  const { listen } = useLive();
  useFocusEffect(
    useCallback(() => {
      let away = false;
      const stop = listen(() => void changed());
      const back = AppState.addEventListener('change', (state) => {
        if (state === 'active' && away) void changed();
        if (state !== 'inactive') away = state === 'background';
      });
      return () => {
        stop();
        back.remove();
      };
    }, [listen, changed]),
  );
}

function Payments({ overview, refreshing, refresh }: { overview: Overview; refreshing: boolean; refresh: () => Promise<void> }) {
  const palette = usePalette();
  const space = usePageSpace();
  const changed = useOverviewChanged();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [choosing, setChoosing] = useState(false);
  const [text, setText] = useState('');
  const [field, setField] = useState(0);
  const search = useDebounced(text, SEARCH_WAIT_MS);
  const { categories, methods = [] } = overview.firstPage;
  const query = activityQuery(filters, search, methods);
  const { listing, more, retry, replace } = useActivityPages(overview.firstPage, query, () => void refresh());
  const custom = useCustomCategories({ later: true });
  const payment = useSheet<PaymentOpen>();
  const reason = useSheet<LedgerRow>();
  useFreshWhileOpen();

  const chips = filterChips(filters).length;
  const clear = () => {
    setFilters(NO_FILTERS);
    setText('');
    setField((key) => key + 1);
  };
  const addCategory = (row: LedgerRow) => {
    custom.reload();
    reason.show(row);
  };
  const days = listing.status === 'ready' ? shownDays(listing.page.rows, overview.today, overview.currency, !!listing.page.nextCursor) : [];

  const empty =
    listing.status === 'loading' ? (
      <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading" />
    ) : listing.status === 'error' ? (
      <View style={styles.problem}>
        <Text style={[styles.problemText, { color: palette.muted }]} accessibilityRole="alert">
          {listing.text}
        </Text>
        <Button title="Try again" kind="plain" onPress={retry} />
      </View>
    ) : isPlainQuery(query) ? (
      <EmptyState art={<GhostPayments />} title="No payments yet">
        <Button title="Tell Alfred about one" onPress={() => router.navigate('/')} />
      </EmptyState>
    ) : (
      <EmptyState art={<GhostPayments searching />} title={nothingText(chips, search)}>
        <Button title={chips ? 'Clear filters' : 'Clear search'} kind="secondary" onPress={clear} />
      </EmptyState>
    );

  const footer =
    listing.status !== 'ready' || listing.more === 'idle' ? undefined : listing.more === 'loading' ? (
      <ActivityIndicator style={styles.more} color={palette.muted} />
    ) : (
      <Button title="Load more" kind="plain" onPress={more} />
    );

  return (
    <Screen>
      <SectionList
        sections={days.map((day) => ({ key: day.date, name: day.name, net: day.net, data: day.rows }))}
        keyExtractor={(row) => row.id}
        stickySectionHeadersEnabled={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingTop: space.top, paddingBottom: space.bottom }]}
        scrollIndicatorInsets={{ top: space.top, bottom: space.bottom }}
        ListHeaderComponent={<FilterChips filters={filters} onChange={setFilters} />}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderSectionHeader={({ section }) => <DayHeader name={section.name} net={section.net} first={section.key === days[0]?.date} />}
        renderItem={({ item }) => (
          <PaymentRow
            plain
            row={item}
            subtitle={activitySubtitle(item)}
            onPress={() => payment.show({ row: item, editing: null })}
            onAddCategory={item.type !== 'transfer' && needsCategory(item) ? () => addCategory(item) : undefined}
          />
        )}
        onEndReached={() => {
          if (listing.status === 'ready' && listing.more === 'idle') more();
        }}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} progressViewOffset={space.top} tintColor={palette.muted} />}
      />
      <PageHeader title="Activity">
        <Glass style={styles.search}>
          <SymbolView name="magnifyingglass" size={17} tintColor={palette.muted} />
          <TextInput
            key={field}
            style={[styles.searchInput, { color: palette.ink }]}
            placeholder="Search"
            placeholderTextColor={palette.muted}
            onChangeText={setText}
            returnKeyType="search"
            clearButtonMode="while-editing"
            autoCorrect={false}
            accessibilityLabel="Search payments"
          />
        </Glass>
        <RoundButton icon="slider.horizontal.3" label={chips ? `Filters, ${chips} on` : 'Filters'} on={chips > 0} onPress={() => setChoosing(true)} />
      </PageHeader>
      <FilterSheet open={choosing} filters={filters} categories={categories} methods={methods} onApply={setFilters} onClose={() => setChoosing(false)} />
      <PaymentSheet sheet={payment} overview={overview} onChanged={replace} />
      <ReasonSheet
        row={reason.item}
        open={reason.open}
        kind={reason.item?.type ?? 'expense'}
        fromText
        custom={custom.custom}
        today={overview.today}
        onSaved={(row, choice) => {
          reason.close();
          if (row.type !== 'transfer') replace(row.id, withCategory(row, choice));
          void changed();
        }}
        onClose={reason.close}
        onDismissed={reason.dismissed}
      />
    </Screen>
  );
}

function DayHeader({ name, net, first }: { name: string; net: string | null; first: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.day, first && styles.firstDay]}>
      <Text accessibilityRole="header" style={[styles.dayName, { color: palette.ink }]}>
        {name}
      </Text>
      {net ? <Text style={[styles.dayNet, { color: palette.muted }]}>{net}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingHorizontal: Spacing.three },
  search: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: 22, paddingLeft: 14, paddingRight: 10 },
  searchInput: { flex: 1, minWidth: 0, height: 44, padding: 0, fontSize: 16 },
  waiting: { paddingVertical: 80 },
  problem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, paddingBottom: 40 },
  problemText: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  more: { paddingVertical: Spacing.four },
  day: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, paddingTop: 18, paddingBottom: 4 },
  firstDay: { paddingTop: 0 },
  dayName: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600' },
  dayNet: { fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'] },
});
