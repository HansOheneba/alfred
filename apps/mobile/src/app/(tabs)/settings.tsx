import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { CheckRow, Problem, TimeField } from '@/components/money/form';
import { Card, RowLine } from '@/components/money/parts';
import { Screen, Title } from '@/components/money/screen';
import { Sheet, useSheet, type SheetAction } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { apiFetch } from '@/lib/api';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, KIND_LABEL, fallbackCategory, mergeTargets, type CustomCategory, type Kind } from '@/lib/categories';
import { API_URL } from '@/lib/config';
import { capitalised, currencyChoices, currencyName, CURRENCY_CHANGE_NOTE, flagFor } from '@/lib/currency';
import { useCustomCategories } from '@/lib/custom-categories';
import { useOverviewChanged } from '@/lib/overview';
import {
  applyPatch, checkinFields, checkinTimes, flagsFor, frequencyOf, minuteOf, pickCheckinTime, SETTINGS_FREQUENCIES, SLOT_RANGE, timeOf,
  type AppSettings, type SettingsPatch, type SlotKey, type Switch as SwitchKey,
} from '@/lib/settings-view';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/use-palette';
import { failed, succeeded, useEdit, write, type WriteResult } from '@/lib/write';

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

const openWebSettings = () => void Linking.openURL(`${API_URL}/settings`).catch(() => undefined);

/** One change at a time: shown as made while it saves, and put back if it doesn't. */
type Change = { kind: 'patch'; patch: SettingsPatch } | { kind: 'switch'; key: SwitchKey; on: boolean };
type Saving = { status: 'editing' } | { status: 'saving'; change: Change } | { status: 'failed'; text: string };

const applyChange = (settings: AppSettings, change: Change): AppSettings =>
  change.kind === 'patch' ? applyPatch(settings, change.patch) : { ...settings, [change.key]: change.on };

const WHOLE_DAY = { from: 0, to: 23 * 60 + 59 };
/** A time settles this long after the picker stops, so a spin through the hours saves once. */
const PICK_WAIT_MS = 800;
const SWITCHES: readonly { key: SwitchKey; group: string; label: string }[] = [
  { key: 'budgetAlerts', group: 'Alerts', label: 'Budget alerts' },
  { key: 'newsEmails', group: 'Email', label: 'News from Alfred' },
  { key: 'milestones', group: 'Milestones', label: 'Weekly goal and badges' },
];

export default function SettingsScreen() {
  const palette = usePalette();
  const [load, setLoad] = useState<Load>({ status: 'loading' });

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
        keyboardShouldPersistTaps="handled"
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
          <Details settings={load.settings} onSaved={(settings) => setLoad({ status: 'ready', settings, refreshing: false })} />
        )}
        <Group title="Your data">
          <Row label="Download my data" onPress={openWebSettings} external />
          <RowLine inset={Spacing.three} />
          <Row label="What’s new" onPress={openWebSettings} external />
          <RowLine inset={Spacing.three} />
          <Row label="Help and feedback" onPress={openWebSettings} external />
        </Group>
        <Button title="Sign out" kind="danger" onPress={confirmSignOut} />
      </ScrollView>
    </Screen>
  );
}

function Details({ settings, onSaved }: { settings: AppSettings; onSaved: (settings: AppSettings) => void }) {
  const palette = usePalette();
  const changed = useOverviewChanged();
  const [saving, setSaving] = useState<Saving>({ status: 'editing' });
  const currencySheet = useSheet<'currency'>();
  const categoriesSheet = useSheet<'categories'>();
  const shown = saving.status === 'saving' ? applyChange(settings, saving.change) : settings;
  const busy = saving.status === 'saving';

  // PATCH /api/settings answers with every setting; the switches' route answers only the one it changed.
  const send = async (change: Change): Promise<WriteResult<{ settings: AppSettings }>> => {
    if (change.kind === 'patch') return write('/api/settings', 'PATCH', change.patch, 'Couldn’t save');
    const result = await write('/api/settings/reminders', 'POST', { [change.key]: change.on }, 'Couldn’t save');
    return result.ok ? { ok: true, body: { settings: applyChange(settings, change) } } : result;
  };
  const save = async (change: Change): Promise<boolean> => {
    if (busy) return false;
    setSaving({ status: 'saving', change });
    const result = await send(change);
    if (!result.ok) {
      failed();
      setSaving({ status: 'failed', text: result.text });
      return false;
    }
    succeeded();
    onSaved(result.body.settings);
    setSaving({ status: 'editing' });
    if (change.kind === 'patch' && change.patch.currency) void changed();
    return true;
  };

  const editName = () =>
    Alert.prompt(
      'Your name',
      'What Alfred calls you.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: (typed?: string) => {
            const name = (typed ?? '').trim();
            if (name && name !== settings.name) void save({ kind: 'patch', patch: { preferredName: name } });
          },
        },
      ],
      'plain-text',
      settings.name,
    );

  const pickCurrency = (code: string) => {
    if (code === settings.currency) return currencySheet.close();
    Alert.alert(`Change your currency to ${code}?`, CURRENCY_CHANGE_NOTE, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change currency', onPress: async () => (await save({ kind: 'patch', patch: { currency: code } })) && currencySheet.close() },
    ]);
  };

  const times = checkinFields(shown.checkins);
  const frequency = frequencyOf({ morning: times.morningEnabled, commute: times.commuteEnabled, evening: times.eveningEnabled });
  const pickFrequency = (value: typeof frequency) => {
    if (value === frequency) return;
    const on = flagsFor(value);
    void save({ kind: 'patch', patch: { morningEnabled: on.morning, commuteEnabled: on.commute, eveningEnabled: on.evening } });
  };
  const pickTime = (slot: SlotKey, time: string) => void save({ kind: 'patch', patch: pickCheckinTime(checkinFields(settings.checkins), slot, time) });

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${shown.name || 'Add your name'}, ${shown.email}`}
        accessibilityHint="Changes your name"
        disabled={busy}
        onPress={editName}>
        {({ pressed }) => (
          <Card style={[styles.profile, pressed && { backgroundColor: palette.surface2 }]}>
            <View style={[styles.avatar, { backgroundColor: palette.accentSoft }]}>
              <SymbolView name="person.fill" size={22} tintColor={palette.accent} />
            </View>
            <View style={styles.who}>
              <Text style={[styles.name, { color: shown.name ? palette.ink : palette.accent }]}>{shown.name || 'Add your name'}</Text>
              <Text style={[styles.email, { color: palette.muted }]}>{shown.email}</Text>
            </View>
            <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={palette.muted} />
          </Card>
        )}
      </Pressable>
      <Group title="Your money">
        <Row label="Currency" value={shown.currency} onPress={busy ? undefined : () => currencySheet.show('currency')} />
        <RowLine inset={Spacing.three} />
        <Row label="Categories" onPress={() => categoriesSheet.show('categories')} />
        <RowLine inset={Spacing.three} />
        <Row label="Time zone" value={shown.timezone.replace(/_/g, ' ')} />
      </Group>
      <Group title="Check-ins">
        {SETTINGS_FREQUENCIES.map((item, index) => (
          <View key={item.value}>
            {index ? <RowLine inset={Spacing.three} /> : null}
            <CheckRow label={item.label} on={frequency === item.value} disabled={busy} onPress={() => pickFrequency(item.value)} />
          </View>
        ))}
      </Group>
      {frequency !== 'off' ? (
        <Group title="When">
          {checkinTimes(shown.checkins).map((item, index) => (
            <View key={item.slot}>
              {index ? <RowLine inset={Spacing.three} /> : null}
              <TimeRow label={item.label} time={item.time} range={frequency === 'three' ? SLOT_RANGE[item.slot] : WHOLE_DAY} disabled={busy} onPick={(time) => pickTime(item.slot, time)} />
            </View>
          ))}
        </Group>
      ) : null}
      {SWITCHES.map((item) => (
        <Group key={item.key} title={item.group}>
          <View style={styles.row}>
            <Text style={[styles.label, { color: palette.ink }]}>{item.label}</Text>
            <Switch
              value={shown[item.key]}
              disabled={busy}
              trackColor={{ true: palette.accent }}
              accessibilityLabel={item.label}
              onValueChange={(on) => void save({ kind: 'switch', key: item.key, on })}
            />
          </View>
        </Group>
      ))}
      {saving.status === 'failed' ? <Problem text={saving.text} /> : null}
      <CurrencySheet
        open={currencySheet.open}
        current={shown.currency}
        saving={saving}
        onPick={pickCurrency}
        onClose={currencySheet.close}
        onDismissed={currencySheet.dismissed}
      />
      <CategoriesSheet open={categoriesSheet.open} onClose={categoriesSheet.close} onDismissed={categoriesSheet.dismissed} />
    </>
  );
}

/** A check-in's time with the system picker; the save waits until the picker has settled. */
function TimeRow({ label, time, range, disabled, onPick }: { label: string; time: string; range: { from: number; to: number }; disabled: boolean; onPick: (time: string) => void }) {
  const palette = usePalette();
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const change = (minute: number) => {
    setDraft(minute);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setDraft(null);
      onPick(timeOf(minute));
    }, PICK_WAIT_MS);
  };
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
      <TimeField minute={draft ?? minuteOf(time)} range={range} disabled={disabled} onChange={change} />
    </View>
  );
}

function CurrencySheet({ open, current, saving, onPick, onClose, onDismissed }: {
  open: boolean;
  current: string;
  saving: Saving;
  onPick: (code: string) => void;
  onClose: () => void;
  onDismissed: () => void;
}) {
  const palette = usePalette();
  const [search, setSearch] = useState('');
  const codes = currencyChoices(search, current);
  const busy = saving.status === 'saving';
  return (
    <Sheet
      open={open}
      title="Currency"
      onClose={onClose}
      onDismissed={() => {
        setSearch('');
        onDismissed();
      }}
      trailing={{ title: 'Done', onPress: onClose, busy }}>
      <View style={[styles.search, { backgroundColor: palette.surface2 }]}>
        <SymbolView name="magnifyingglass" size={16} tintColor={palette.muted} />
        <TextInput
          style={[styles.searchInput, { color: palette.ink }]}
          value={search}
          onChangeText={setSearch}
          placeholder="Search currencies"
          placeholderTextColor={palette.muted}
          autoCorrect={false}
          clearButtonMode="while-editing"
          accessibilityLabel="Search currencies"
        />
      </View>
      {codes.length ? (
        <Card>
          {codes.map((code, index) => (
            <View key={code}>
              {index ? <RowLine inset={Spacing.three} /> : null}
              <CheckRow label={capitalised(currencyName(code))} detail={code} lead={flagFor(code)} on={code === current} disabled={busy} onPress={() => onPick(code)} />
            </View>
          ))}
        </Card>
      ) : (
        <Text style={[styles.none, { color: palette.muted }]}>No currency matches “{search.trim()}”.</Text>
      )}
      {saving.status === 'failed' ? <Problem text={saving.text} /> : null}
    </Sheet>
  );
}

/** Built-in categories, their own, adding one, and removing one of theirs with somewhere for its payments to go. */
function CategoriesSheet({ open, onClose, onDismissed }: { open: boolean; onClose: () => void; onDismissed: () => void }) {
  const palette = usePalette();
  const changed = useOverviewChanged();
  const categories = useCustomCategories({ later: true });
  const { edit, run, reset } = useEdit();
  const [removing, setRemoving] = useState<{ category: CustomCategory; moveTo: string } | null>(null);
  const reload = categories.reload;
  useEffect(() => {
    if (open) reload();
  }, [open, reload]);
  const busy = edit.status === 'saving';

  const add = (type: Kind) =>
    Alert.prompt(`New ${KIND_LABEL[type].toLowerCase()} category`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Add',
        onPress: async (typed?: string) => {
          const name = (typed ?? '').trim();
          if (!name) return;
          if (await run(() => write('/api/categories', 'POST', { name, type }, 'Couldn’t add it'))) reload();
        },
      },
    ]);
  const remove = async () => {
    if (!removing) return;
    const removed = await run(() => write('/api/categories', 'DELETE', { categoryId: removing.category.categoryId, moveTo: removing.moveTo }, 'Couldn’t remove it'));
    if (!removed) return;
    setRemoving(null);
    reload();
    void changed();
  };
  const back = () => {
    reset();
    setRemoving(null);
  };

  let title = 'Categories';
  let leading: SheetAction | undefined;
  let trailing: SheetAction | undefined;
  if (removing) {
    title = `Remove ${removing.category.name}?`;
    leading = { title: 'Back', onPress: back, disabled: busy };
    trailing = { title: 'Done', onPress: onClose, disabled: busy };
  }

  const own = categories.custom;
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      onDismissed={() => {
        back();
        onDismissed();
      }}
      leading={leading}
      trailing={trailing}>
      {removing ? (
        <>
          <Group title="Move its payments to">
            {mergeTargets(removing.category, own).map((name, index) => (
              <View key={name}>
                {index ? <RowLine inset={Spacing.three} /> : null}
                <CheckRow label={name} on={removing.moveTo === name} disabled={busy} onPress={() => setRemoving({ ...removing, moveTo: name })} />
              </View>
            ))}
          </Group>
          {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
          <Button title="Remove category" kind="danger" busy={busy} onPress={() => void remove()} />
        </>
      ) : (
        <>
          {categories.load.status === 'error' ? <Problem text={categories.load.text} /> : null}
          {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
          {(['expense', 'income'] as const).map((type) => {
            const mine = own.filter((item) => item.type === type);
            const builtIn: readonly string[] = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
            return (
              <Group key={type} title={KIND_LABEL[type]}>
                {mine.map((item, index) => (
                  <View key={item.categoryId}>
                    {index ? <RowLine inset={Spacing.three} /> : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${item.name}`}
                      disabled={busy}
                      onPress={() => {
                        reset();
                        setRemoving({ category: item, moveTo: fallbackCategory(item.type) });
                      }}
                      style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.surface2 }]}>
                      <Text style={[styles.label, { color: palette.ink }]}>{item.name}</Text>
                      <SymbolView name="trash" size={16} tintColor={palette.danger} />
                    </Pressable>
                  </View>
                ))}
                {builtIn.map((name, index) => (
                  <View key={name}>
                    {index || mine.length ? <RowLine inset={Spacing.three} /> : null}
                    <View style={styles.row} accessible accessibilityLabel={`${name}, built in`}>
                      <Text style={[styles.label, { color: palette.ink }]}>{name}</Text>
                      <Text style={[styles.value, { color: palette.muted }]}>Built in</Text>
                    </View>
                  </View>
                ))}
                <RowLine inset={Spacing.three} />
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => add(type)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.surface2 }]}>
                  <SymbolView name="plus.circle.fill" size={20} tintColor={palette.accent} />
                  <Text style={[styles.label, { color: palette.accent }]}>Add a {KIND_LABEL[type].toLowerCase()} category</Text>
                </Pressable>
              </Group>
            );
          })}
        </>
      )}
    </Sheet>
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

/** A settings row: read-only, opening a screen here, or opening Alfred on the web. */
function Row({ label, value, onPress, external = false }: { label: string; value?: string; onPress?: () => void; external?: boolean }) {
  const palette = usePalette();
  const content = (
    <>
      <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
      {value ? <Text style={[styles.value, { color: palette.muted }]}>{value}</Text> : null}
      {onPress ? <SymbolView name={external ? 'arrow.up.right' : 'chevron.right'} size={13} weight="semibold" tintColor={palette.muted} /> : null}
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
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityHint={external ? 'Opens Alfred on the web' : undefined}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, minHeight: 48, paddingVertical: 8 },
  label: { flex: 1, fontSize: 16 },
  value: { fontSize: 16, textAlign: 'right', flexShrink: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: 12, paddingHorizontal: 12, height: 40 },
  searchInput: { flex: 1, fontSize: 17, height: 40 },
  none: { fontSize: 15, textAlign: 'center' },
});
