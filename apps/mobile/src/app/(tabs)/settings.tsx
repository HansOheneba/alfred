import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card, RowLine } from '@/components/money/parts';
import { Screen, Title } from '@/components/money/screen';
import { Spacing } from '@/constants/theme';
import { apiFetch } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { checkinFrequency, checkinTimes, type AppSettings } from '@/lib/settings-view';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/use-palette';

type Load = { status: 'loading' } | { status: 'ready'; settings: AppSettings; refreshing: boolean } | { status: 'error'; text: string };

async function readSettings(): Promise<Exclude<Load, { status: 'loading' }>> {
  try {
    const response = await apiFetch('/api/settings');
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string; settings?: AppSettings };
    if (!response.ok || !body.ok || !body.settings) return { status: 'error', text: body.text || 'Settings could not be loaded.' };
    return { status: 'ready', settings: body.settings, refreshing: false };
  } catch {
    return { status: 'error', text: 'Alfred could not reach the server.' };
  }
}

/** The web's pages for what the app can't do yet: the data download, and What's new and Help in web Settings. */
const WEB = { download: '/api/account/export', settings: '/settings' } as const;
const openWeb = (path: string) => void Linking.openURL(`${API_URL}${path}`).catch(() => undefined);
const onOff = (on: boolean) => (on ? 'On' : 'Off');

/** Who is signed in, their money and notification choices (read-only for now), their data, and signing out. */
export default function SettingsScreen() {
  const palette = usePalette();
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  // Read once when the tab first shows; pull to refresh brings in a change made on the web.
  useEffect(() => {
    void readSettings().then(setLoad);
  }, []);

  const refresh = () => {
    setLoad((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    void readSettings().then(setLoad);
  };

  function confirmSignOut() {
    Alert.alert('Sign out of Alfred?', 'You can sign back in with your email.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void supabase.auth.signOut({ scope: 'local' }) },
    ]);
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={load.status === 'ready' && load.refreshing} onRefresh={refresh} tintColor={palette.muted} />}>
        <Title>Settings</Title>
        {load.status === 'loading' ? (
          <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading" />
        ) : load.status === 'error' ? (
          <View style={styles.problem}>
            <Text style={[styles.problemText, { color: palette.muted }]} accessibilityRole="alert">
              {load.text}
            </Text>
            <Button title="Try again" kind="plain" onPress={refresh} />
          </View>
        ) : (
          <Details settings={load.settings} />
        )}
        <Group title="Your data">
          <Row label="Download my data" onPress={() => openWeb(WEB.download)} external />
          <RowLine inset={Spacing.three} />
          <Row label="What’s new" onPress={() => openWeb(WEB.settings)} external />
          <RowLine inset={Spacing.three} />
          <Row label="Help and feedback" onPress={() => openWeb(WEB.settings)} external />
        </Group>
        <Button title="Sign out" kind="danger" onPress={confirmSignOut} />
      </ScrollView>
    </Screen>
  );
}

function Details({ settings }: { settings: AppSettings }) {
  const palette = usePalette();
  const times = checkinTimes(settings.checkins);
  return (
    <>
      <Card style={styles.profile}>
        <View style={[styles.avatar, { backgroundColor: palette.accentSoft }]}>
          <SymbolView name="person.fill" size={22} tintColor={palette.accent} />
        </View>
        <View style={styles.who}>
          <Text style={[styles.name, { color: settings.name ? palette.ink : palette.muted }]}>{settings.name || 'No name yet'}</Text>
          <Text style={[styles.email, { color: palette.muted }]} selectable>
            {settings.email}
          </Text>
        </View>
      </Card>
      <Group title="Your money">
        <Row label="Currency" value={settings.currency} />
        <RowLine inset={Spacing.three} />
        <Row label="Time zone" value={settings.timezone.replace(/_/g, ' ')} />
      </Group>
      <Group title="Notifications">
        <Row label="Check-ins" value={checkinFrequency(settings.checkins)} />
        {times.map((item) => (
          <View key={item.label}>
            <RowLine inset={Spacing.three} />
            <Row label={item.label} value={item.time} />
          </View>
        ))}
        <RowLine inset={Spacing.three} />
        <Row label="Budget alerts" value={onOff(settings.budgetAlerts)} />
        <RowLine inset={Spacing.three} />
        <Row label="News from Alfred" value={onOff(settings.newsEmails)} />
        <RowLine inset={Spacing.three} />
        <Row label="Weekly goal and badges" value={onOff(settings.milestones)} />
      </Group>
      <Text style={[styles.footnote, { color: palette.muted }]}>To change these, use Alfred on the web for now.</Text>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.groupTitle, { color: palette.muted }]}>
        {title.toUpperCase()}
      </Text>
      <Card>{children}</Card>
    </View>
  );
}

/** A settings line: a label and its value, or a link out to the web. */
function Row({ label, value, onPress, external = false }: { label: string; value?: string; onPress?: () => void; external?: boolean }) {
  const palette = usePalette();
  const content = (
    <>
      <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
      {value ? <Text style={[styles.value, { color: palette.muted }]}>{value}</Text> : null}
      {external ? <SymbolView name="arrow.up.right" size={13} weight="semibold" tintColor={palette.muted} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={value ? `${label}, ${value}` : label}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint="Opens Alfred on the web"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.surface2 }]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.four },
  waiting: { paddingVertical: 80 },
  problem: { alignItems: 'center', gap: Spacing.three, paddingVertical: 40 },
  problemText: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: Spacing.three },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  who: { flex: 1, gap: 2 },
  name: { fontSize: 18, fontWeight: '600' },
  email: { fontSize: 14 },
  group: { gap: Spacing.two },
  groupTitle: { fontSize: 13, letterSpacing: 0.3, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, minHeight: 48, paddingVertical: 12 },
  label: { flex: 1, fontSize: 16 },
  value: { fontSize: 16, textAlign: 'right', flexShrink: 1 },
  footnote: { fontSize: 13, lineHeight: 18, paddingHorizontal: Spacing.three, marginTop: -Spacing.two },
});
