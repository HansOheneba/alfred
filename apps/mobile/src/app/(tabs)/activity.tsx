import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Card, EmptyCard } from '@/components/money/parts';
import { PaymentRow } from '@/components/money/payment-row';
import { PaymentSheet, type PaymentOpen } from '@/components/money/payment-sheet';
import { PageHeader, usePageSpace } from '@/components/page';
import { MoneyScroll, Screen } from '@/components/money/screen';
import { useSheet } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { useActivityPages } from '@/lib/transaction-pages';
import { useOverview } from '@/lib/overview';
import {
  ACTIVITY_SHOWS, activityDays, activityMonth, isPlainQuery, rowSubtitle,
  type ActivityDay, type ActivityShow, type Overview,
} from '@/lib/overview-view';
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

function Payments({ overview, refreshing, refresh }: { overview: Overview; refreshing: boolean; refresh: () => Promise<void> }) {
  const palette = usePalette();
  const space = usePageSpace();
  const [show, setShow] = useState<ActivityShow>('all');
  const [text, setText] = useState('');
  const [field, setField] = useState(0);
  const search = useDebounced(text, SEARCH_WAIT_MS);
  const query = { show, search };
  const { listing, more, retry } = useActivityPages(overview.firstPage, query, () => void refresh());
  const sheet = useSheet<PaymentOpen>();

  const clear = () => {
    setShow('all');
    setText('');
    setField((key) => key + 1);
  };
  const nothingYet = isPlainQuery(query) && listing.status === 'ready' && listing.page.total === 0;
  const days = listing.status === 'ready' ? activityDays(listing.page.rows, overview.today, overview.currency) : [];
  const month = activityMonth(overview);

  const header = (
    <View style={styles.header}>
      <View style={[styles.search, { backgroundColor: palette.surface2 }]}>
        <SymbolView name="magnifyingglass" size={16} tintColor={palette.muted} />
        <TextInput
          key={field}
          style={[styles.searchInput, { color: palette.ink }]}
          placeholder="Search payments"
          placeholderTextColor={palette.muted}
          onChangeText={setText}
          returnKeyType="search"
          clearButtonMode="while-editing"
          autoCorrect={false}
          accessibilityLabel="Search payments"
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
        {ACTIVITY_SHOWS.map(([value, label]) => {
          const on = show === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setShow(value)}
              style={[styles.chip, { backgroundColor: on ? palette.accent : palette.surface2 }]}>
              <Text style={[styles.chipText, { color: on ? '#ffffff' : palette.ink }]}>{label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {nothingYet ? null : (
        <Card style={styles.month}>
          <View style={styles.monthSide} accessible accessibilityLabel={`In this month ${month.income}`}>
            <Text style={[styles.monthLabel, { color: palette.muted }]}>In this month</Text>
            <Text style={[styles.monthAmount, { color: palette.income }]}>{month.income}</Text>
          </View>
          <View style={[styles.monthLine, { backgroundColor: palette.line }]} />
          <View style={styles.monthSide} accessible accessibilityLabel={`Out this month ${month.spent}`}>
            <Text style={[styles.monthLabel, { color: palette.muted }]}>Out this month</Text>
            <Text style={[styles.monthAmount, { color: palette.outgoing }]}>{month.spent}</Text>
          </View>
        </Card>
      )}
    </View>
  );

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
    ) : nothingYet ? (
      <EmptyCard icon="list.bullet.rectangle" title="No payments yet" text="Tell Alfred about a payment in the Alfred tab, and it shows up here." />
    ) : (
      <EmptyCard icon="magnifyingglass" title="Nothing matches">
        <Button title="Clear filters" kind="plain" onPress={clear} />
      </EmptyCard>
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
        sections={days.map((day) => ({ key: day.date, day, data: day.rows }))}
        keyExtractor={(row) => row.id}
        stickySectionHeadersEnabled={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingTop: space.top, paddingBottom: space.bottom }]}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderSectionHeader={({ section }) => <DayHeader day={section.day} />}
        renderItem={({ item, index, section }) => (
          <View
            style={[
              styles.cell,
              { backgroundColor: palette.surface, borderColor: palette.line },
              index === 0 && styles.cellFirst,
              index === section.data.length - 1 && styles.cellLast,
            ]}>
            {index ? <View style={[styles.rowLine, { backgroundColor: palette.line }]} /> : null}
            <PaymentRow row={item} subtitle={rowSubtitle(item)} onPress={() => sheet.show({ row: item, editing: null })} />
          </View>
        )}
        onEndReached={() => {
          if (listing.status === 'ready' && listing.more === 'idle') more();
        }}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} progressViewOffset={space.top} tintColor={palette.muted} />}
      />
      <PageHeader title="Activity" />
      <PaymentSheet sheet={sheet} overview={overview} />
    </Screen>
  );
}

function DayHeader({ day }: { day: ActivityDay }) {
  const palette = usePalette();
  return (
    <View style={styles.day}>
      <Text accessibilityRole="header" style={[styles.dayName, { color: palette.ink }]}>
        {day.name}
      </Text>
      {day.shortDate ? <Text style={[styles.dayNote, { color: palette.muted }]}>{day.shortDate}</Text> : null}
      <Text style={[styles.dayNet, { color: palette.muted }]}>{day.net}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: Spacing.three },
  header: { gap: Spacing.three, paddingBottom: Spacing.two },
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: 12, paddingHorizontal: 12, height: 40 },
  searchInput: { flex: 1, fontSize: 17, height: 40 },
  chips: { gap: Spacing.two },
  chip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontSize: 14, fontWeight: '500' },
  month: { flexDirection: 'row', padding: Spacing.three },
  monthSide: { flex: 1, gap: 4 },
  monthLine: { width: StyleSheet.hairlineWidth, marginHorizontal: Spacing.three },
  monthLabel: { fontSize: 13 },
  monthAmount: { fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  waiting: { paddingVertical: 80 },
  problem: { alignItems: 'center', gap: Spacing.three, paddingVertical: 60 },
  problemText: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  more: { paddingVertical: Spacing.four },
  day: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two, paddingTop: Spacing.four, paddingBottom: Spacing.two },
  dayName: { fontSize: 17, fontWeight: '600' },
  dayNote: { fontSize: 13 },
  dayNet: { marginLeft: 'auto', fontSize: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
  cell: { borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  cellFirst: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  cellLast: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  rowLine: { height: StyleSheet.hairlineWidth, marginLeft: 68 },
});
