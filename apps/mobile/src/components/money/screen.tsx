import type { ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { PageHeader, usePageSpace } from '@/components/page';
import { Spacing } from '@/constants/theme';
import type { OverviewLoad } from '@/lib/overview';
import type { Overview } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

export function Screen({ children }: { children: ReactNode }) {
  const palette = usePalette();
  return <View style={[styles.screen, { backgroundColor: palette.bg }]}>{children}</View>;
}

export function NotReady({ load, onRetry }: { load: Exclude<OverviewLoad, { status: 'ready' }>; onRetry: () => void }) {
  const palette = usePalette();
  if (load.status === 'idle' || load.status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={palette.accent} accessibilityLabel="Loading" />
      </View>
    );
  }
  return (
    <View style={styles.center}>
      <Text style={[styles.problem, { color: palette.muted }]} accessibilityRole={load.status === 'error' ? 'alert' : undefined}>
        {load.text}
      </Text>
      <Button title="Try again" kind="plain" onPress={onRetry} />
    </View>
  );
}

export function PageScroll({ title, right, refreshing, onRefresh, children }: { title: string; right?: ReactNode; refreshing: boolean; onRefresh: () => void; children: ReactNode }) {
  const palette = usePalette();
  const space = usePageSpace();
  return (
    <Screen>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: space.top, paddingBottom: space.bottom }]}
        scrollIndicatorInsets={{ top: space.top, bottom: space.bottom }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} progressViewOffset={space.top} tintColor={palette.muted} />}>
        {children}
      </ScrollView>
      <PageHeader title={title}>{right}</PageHeader>
    </Screen>
  );
}

export function MoneyScroll({ title, load, refresh, right, children }: {
  title: string;
  load: OverviewLoad;
  refresh: () => Promise<void>;
  right?: (overview: Overview) => ReactNode;
  children: (overview: Overview) => ReactNode;
}) {
  const ready = load.status === 'ready';
  return (
    <PageScroll title={title} right={ready ? right?.(load.overview) : null} refreshing={ready && load.refreshing} onRefresh={() => void refresh()}>
      {ready ? children(load.overview) : <NotReady load={load} onRetry={() => void refresh()} />}
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, gap: 18 },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 120, gap: Spacing.three },
  problem: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
});
