import type { ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import type { OverviewLoad } from '@/lib/overview';
import type { Overview } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

/** A tab's page: the phone's background, clear of the status bar and the floating tab bar. */
export function Screen({ children }: { children: ReactNode }) {
  const palette = usePalette();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: palette.bg }]}>
      {children}
    </SafeAreaView>
  );
}

/** The tab's large title, as iOS draws one. */
export function Title({ children }: { children: string }) {
  const palette = usePalette();
  return (
    <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
      {children}
    </Text>
  );
}

/** What a money tab shows until the overview is ready: a spinner, or why not and Try again. */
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

/** A scrolling money tab with pull to refresh; its content draws once the overview is ready. */
export function MoneyScroll({ title, load, refresh, children }: { title: string; load: OverviewLoad; refresh: () => Promise<void>; children: (overview: Overview) => ReactNode }) {
  const palette = usePalette();
  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={load.status === 'ready' && load.refreshing} onRefresh={() => void refresh()} tintColor={palette.muted} />}>
        <Title>{title}</Title>
        {load.status === 'ready' ? children(load.overview) : <NotReady load={load} onRetry={() => void refresh()} />}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.four },
  title: { fontSize: 34, fontWeight: '700', letterSpacing: 0.4, paddingTop: Spacing.two },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 120, gap: Spacing.three },
  problem: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
});
